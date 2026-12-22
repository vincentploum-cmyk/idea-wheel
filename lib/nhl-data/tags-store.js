// The watch tags' two stored files (lib/nhl-data/tags-pure.js):
//   data/propfinder/tag-logs/<date>.json  each slate team's skaters off PropFinder's full per-game logs. Its own read: the
//                                         slate's pull asks for players with odds alone, which leaves the injured out.
//   data/tags/<date>.json                 every skater on the board of a game before puck drop, his tags and the board's
//                                         read, the last stamp before the start staying: what the History tab grades.
import { readJson, writeJson } from '../nhl-store';
import { fetchSchedule } from './api';
import { propfinderConfigured, pfGetJson, playersPath, teamAbbr } from './propfinder-api';
import { started } from './scores-store';
import { TAGS } from './tags-pure';
import { teamAbbrFromText } from './teams';
import { rotowirePath } from './rotowire';
import { addDays, todayET } from './util';
import { seasonYearOf } from './picks-pure';

export const tagLogsPath = (date) => `data/propfinder/tag-logs/${date}.json`;
export const tagsPath = (date) => `data/tags/${date}.json`;
/** The logs are read again after this long, so a slate first read in the night has last night's late games. */
const STALE_MS = 5 * 3600 * 1000;
const RETRY_MS = 30 * 60 * 1000;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r3 = (v) => Math.round(v * 1000) / 1000;
const mins = (s) => { const [m, sec] = String(s || '').split(':').map(Number); return (Number.isFinite(m) ? m : 0) + (Number.isFinite(sec) ? sec / 60 : 0); };
const codes = new Map();
const abbr = (code) => { if (!codes.has(code)) codes.set(code, teamAbbrFromText(code)); return codes.get(code); };

/**
 * PropFinder players (`hydrate=stats`) → { [team]: { games, pp, skaters: [{ name, d, n, xg, pp, share }] } }: each
 * skater's games this season before `date` with his expected goals and power-play minutes a game, and his share of the
 * team's power-play time over its last ten games (`share`, the games he played for this team).
 */
export function tagLogs(players, { season, date }) {
  const log = [];
  for (const p of players || []) {
    if (!p?.name || p.positionGroup === 'G' || p.position === 'G') continue;
    const games = (p.stats || []).filter((s) => num(s.season) === season && s.seasonType === 'REG' && s.gameDate && todayET(new Date(s.gameDate)) < date);
    if (games.length) log.push({ p, team: abbr(p.team?.code), games });
  }
  const nights = {}; // team → gameId → instant
  for (const { games } of log) for (const s of games) { const t = abbr(s.teamCode); if (t) (nights[t] ||= new Map()).set(s.gameId, Date.parse(s.gameDate)); }
  const out = {};
  for (const [team, byId] of Object.entries(nights)) {
    const recent = new Set([...byId].sort((a, b) => b[1] - a[1]).slice(0, TAGS.teamGames).map(([id]) => id));
    const on = (s) => abbr(s.teamCode) === team && recent.has(s.gameId);
    const rows = log.map(({ p, team: now, games }) => ({ p, now, games, ppRecent: games.filter(on).reduce((a, s) => a + mins(s.powerplayTimeOnIce), 0) })).filter((r) => r.now === team || r.ppRecent > 0);
    const pp = rows.reduce((a, r) => a + r.ppRecent, 0);
    out[team] = {
      games: recent.size, pp: r3(pp),
      skaters: rows.map(({ p, games, ppRecent }) => ({
        name: p.name, d: p.positionGroup === 'D' || p.position === 'D', n: games.length,
        xg: r3(games.reduce((a, s) => a + num(s.individualXg), 0) / games.length),
        pp: r3(games.reduce((a, s) => a + mins(s.powerplayTimeOnIce), 0) / games.length),
        share: pp > 0 ? r3(ppRecent / pp) : 0,
      })),
    };
  }
  return out;
}

const past = new Map(); // date → { reads, teams }

/**
 * RotoWire's stored units of the `days` nights before `date`, { [date]: teams }: what the PP up / PP down tags compare
 * with. The same object comes back while the stored reads are the same, or the board would be built again on every call.
 */
export async function pastPowerPlays(date, days = 16) {
  const nights = Array.from({ length: days }, (_, i) => addDays(date, -1 - i));
  const reads = await Promise.all(nights.map((d) => readJson(rotowirePath(d)).catch(() => null)));
  const kept = past.get(date);
  if (kept && kept.reads.every((r, i) => r === reads[i])) return kept.teams;
  const teams = Object.fromEntries(nights.map((d, i) => [d, reads[i]?.teams || null]).filter(([, t]) => t));
  past.delete(date); past.set(date, { reads, teams });
  if (past.size > 4) past.delete(past.keys().next().value);
  return teams;
}

let triedAt = 0;

/**
 * Today's slate's logs, read when there are none or they are stale (a failed read is tried again after half an hour and
 * keeps the stored file). Two teams a call: a team's logs are about 3 MB. Null when there was nothing to do.
 */
export async function ensureTagLogs(date, { now = Date.now(), get = pfGetJson, schedule = null } = {}) {
  if (!propfinderConfigured() || date !== todayET(new Date(now))) return null;
  const have = await readJson(tagLogsPath(date));
  if (have?.at && now - Date.parse(have.at) < STALE_MS) return null;
  if (now - triedAt < RETRY_MS) return null;
  triedAt = now;
  const games = schedule || await fetchSchedule(date);
  const slate = [...new Set(games.flatMap((g) => [g.away, g.home]).filter(Boolean))];
  if (!slate.length) return null;
  const ids = (await get('/NHL/teams')).map((t) => ({ id: t.id, team: teamAbbr(t) })).filter((t) => slate.includes(t.team)).map((t) => t.id);
  const teams = {};
  const season = seasonYearOf(date);
  for (let i = 0; i < ids.length; i += 2) {
    const got = tagLogs(await get(playersPath(ids.slice(i, i + 2), { hydrate: 'stats', oddsOnly: false })), { season, date });
    // A traded player's games for his old team sit in his log: only the slate teams of this call are whole.
    for (const [team, v] of Object.entries(got)) if (!teams[team] || v.skaters.length > teams[team].skaters.length) teams[team] = v;
  }
  for (const t of Object.keys(teams)) if (!slate.includes(t)) delete teams[t];
  if (!Object.keys(teams).length) throw new Error('PropFinder returned no logs for the slate');
  await writeJson(tagLogsPath(date), { at: new Date(now).toISOString(), date, teams });
  triedAt = 0;
  return { teams: Object.keys(teams).length, missing: slate.filter((t) => !teams[t]) };
}

/**
 * Store every skater's tags and the board's read of him for the games on `date` that have not started (`board` =
 * buildPicks(date, { withSkaters: true })). A game under way keeps its stored entry; one without PropFinder's logs is not stored.
 */
export async function stampTags(date, board, { now = Date.now(), today = null } = {}) {
  const games = { ...((await readJson(tagsPath(date)))?.games || {}) }; // a failed read throws: never write over the night's tags
  let stored = 0;
  for (const g of board?.games || []) {
    if (!g.tagged || !g.all?.length || g.final || started(g, date, now, today)) continue;
    games[g.id] = {
      at: new Date(now).toISOString(), startTimeUTC: g.startTimeUTC || null,
      skaters: g.all.filter((c) => c.lamS > 0).map((c) => ({ id: c.id, name: c.name, team: c.team, lamS: c.lamS, lamG: c.lamG, p3: c.chances?.p3 ?? null, p1g: c.chances?.p1g ?? null, ...(c.tags ? { tags: c.tags } : {}) })),
    };
    stored += 1;
  }
  if (stored) await writeJson(tagsPath(date), { date, updatedAt: new Date(now).toISOString(), games });
  return { stored };
}

/** The stored skaters of one played game with their box-score shots and goals; a skater who did not play is left out. */
export function gradeTags(date, stored, game) {
  const box = new Map((game?.skaters || []).map((s) => [s.id, s]));
  return (stored?.skaters || []).filter((c) => box.has(c.id)).map((c) => ({ ...c, date, gameId: game.id, sog: num(box.get(c.id).sog), g: num(box.get(c.id).g) }));
}
