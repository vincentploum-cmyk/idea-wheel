// ESPN's public NFL feeds: the week's schedule with scores, and the finished games' box
// scores the board grades its picks against. Pure parsing is separate from the fetches.
import { calendarWindows } from './week';
import { teamAbbrFromText } from './teams';
import { MARKETS, PERIODS, periodField } from './markets';
import { getJson } from '../picks/http';
import { parseInjuryFeed, NFL_FANTASY } from '../picks/injury-feed';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';

/** The week's games from a scoreboard payload: [{ id, date, away, home, state, final, awayScore, homeScore, detail, odds }]. */
export function parseScoreboard(j) {
  const games = [];
  for (const e of j?.events || []) {
    const comp = e.competitions?.[0];
    if (!comp) continue;
    const side = (ha) => comp.competitors?.find((c) => c.homeAway === ha);
    const away = side('away'); const home = side('home');
    const a = teamAbbrFromText(away?.team?.abbreviation) || teamAbbrFromText(away?.team?.displayName);
    const h = teamAbbrFromText(home?.team?.abbreviation) || teamAbbrFromText(home?.team?.displayName);
    if (!a || !h) continue;
    const st = e.status?.type || comp.status?.type || {};
    const odds = comp.odds?.[0];
    games.push({
      id: String(e.id), date: e.date, away: a, home: h,
      state: st.state || 'pre', final: !!st.completed, detail: st.shortDetail || st.detail || '',
      awayScore: st.state === 'pre' ? null : Number(away?.score ?? 0), homeScore: st.state === 'pre' ? null : Number(home?.score ?? 0),
      odds: odds ? { spread: odds.details || null, total: odds.overUnder ?? null } : null,
    });
  }
  games.sort((x, y) => String(x.date).localeCompare(String(y.date)) || x.away.localeCompare(y.away));
  return {
    season: j?.season?.year ?? null, type: j?.season?.type ?? null, week: j?.week?.number ?? null,
    byes: (j?.week?.teamsOnBye || []).map((t) => teamAbbrFromText(t.abbreviation)).filter(Boolean),
    games,
  };
}

/** Schedule + scores of one week (seasontype 2 regular, 3 postseason), with the season calendar. */
export async function fetchWeek(season, week, type = 2) {
  // The season goes as `dates=`: ESPN ignores `year=` and answers with its current season, which is then not stored
  // under the season asked for.
  const j = await getJson(`${SITE}/scoreboard?week=${week}&seasontype=${type}&dates=${season}&limit=100`);
  if (!j) return null;
  if (j.season?.year != null && Number(j.season.year) !== Number(season)) return null;
  return { ...parseScoreboard(j), calendar: calendarWindows(j.leagues?.[0]?.calendar, season), fetchedAt: new Date().toISOString() };
}

/** Today's scoreboard (what ESPN thinks the current week is). */
export async function fetchCurrentWeek() {
  const j = await getJson(`${SITE}/scoreboard?limit=100`);
  if (!j) return null;
  return { ...parseScoreboard(j), calendar: calendarWindows(j.leagues?.[0]?.calendar, j?.season?.year), fetchedAt: new Date().toISOString() };
}

const n = (v) => { const x = Number(String(v ?? '').split('/')[0]); return Number.isFinite(x) ? x : 0; };
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
// Every period field a market settles on: the touchdowns start at 0 (the scoring plays count them, the passer named
// after "pass from"), the yards and the
// receptions are null (the summary has no per-period lines), and the longest completion too, so neither is graded as 0.
const PERIOD_BLANK = { passLong: null };
for (const per of PERIODS) for (const base of per.markets) for (const f of base === 'anytime_td' ? ['rushTd', 'recTd'] : MARKETS[base].fields) { const k = periodField(per.field, f); if (k) PERIOD_BLANK[k] = /Td$/.test(k) ? 0 : null; }
// A touchdown by its scoring type first: a fumble recovered in the end zone or returned on a kickoff carries the play's
// own type ('SFOP', 'K'), not 'TD'.
const isTd = (play) => play?.scoringType?.abbreviation === 'TD' || play?.type?.abbreviation === 'TD';
const slash = (v, i) => { const parts = String(v ?? '').split('/'); const x = Number(parts[i]); return Number.isFinite(x) ? x : 0; };

/** The scorer of a touchdown play's text: "J.K. Dobbins 4 Yd Rush (Wil Lutz Kick)" → "J.K. Dobbins". */
export function tdScorer(text) {
  const m = String(text || '').match(/^(.+?)\s+\d+\s*Yd\b/i);
  if (m) return m[1].trim();
  const m2 = String(text || '').match(/^(.+?)\s+(?:Rush|Pass|Run|Reception|Return|Fumble|Interception)/i);
  return m2 ? m2[1].trim() : null;
}

/**
 * A finished game's player lines from its summary: { id, final, away, home, awayScore, homeScore,
 * players: [{ espnId, name, team, passCmp, passAtt, passYds, passTd, passInt, passLong?, rushAtt, rushYds, rushTd,
 * rushLong, rec, recYds, recTd, recLong, tgt, retTd, td, firstTd }], firstTd: { name, team } }.
 * Touchdowns are read from the box score (rushing + receiving + return) with the scoring plays'
 * order giving the game's first scorer.
 */
export function parseSummary(j) {
  const comp = j?.header?.competitions?.[0];
  const sides = comp?.competitors || [];
  const side = (ha) => sides.find((c) => c.homeAway === ha);
  const away = teamAbbrFromText(side('away')?.team?.abbreviation); const home = teamAbbrFromText(side('home')?.team?.abbreviation);
  const st = comp?.status?.type || {};
  const byId = new Map();
  const get = (team, a) => {
    const key = String(a.athlete?.id || a.athlete?.displayName);
    if (!byId.has(key)) byId.set(key, { espnId: a.athlete?.id ? String(a.athlete.id) : null, name: a.athlete?.displayName || '', team, pos: a.athlete?.position?.abbreviation || null, passCmp: 0, passAtt: 0, passYds: 0, passTd: 0, passInt: 0, rushAtt: 0, rushYds: 0, rushTd: 0, rushLong: 0, rec: 0, recYds: 0, recTd: 0, recLong: 0, tgt: 0, retTd: 0, defTd: 0, specTd: 0, defTkl: 0, defAst: 0, defSacks: 0, defInt: 0, fgMade: 0, fgAtt: 0, xpMade: 0, kickPts: 0, ...PERIOD_BLANK, played: true });
    return byId.get(key);
  };
  for (const t of j?.boxscore?.players || []) {
    const team = teamAbbrFromText(t.team?.abbreviation);
    for (const s of t.statistics || []) {
      const keys = s.keys || [];
      const at = (stats, key) => { const i = keys.indexOf(key); return i >= 0 ? stats[i] : undefined; };
      for (const a of s.athletes || []) {
        const p = get(team, a);
        const v = a.stats || [];
        if (s.name === 'passing') {
          p.passCmp = slash(at(v, 'completions/passingAttempts'), 0); p.passAtt = slash(at(v, 'completions/passingAttempts'), 1);
          p.passYds = n(at(v, 'passingYards')); p.passTd = n(at(v, 'passingTouchdowns')); p.passInt = n(at(v, 'interceptions'));
        } else if (s.name === 'rushing') {
          p.rushAtt = n(at(v, 'rushingAttempts')); p.rushYds = n(at(v, 'rushingYards')); p.rushTd = n(at(v, 'rushingTouchdowns')); p.rushLong = n(at(v, 'longRushing'));
        } else if (s.name === 'receiving') {
          p.rec = n(at(v, 'receptions')); p.recYds = n(at(v, 'receivingYards')); p.recTd = n(at(v, 'receivingTouchdowns')); p.recLong = n(at(v, 'longReception')); p.tgt = n(at(v, 'receivingTargets'));
        } else if (s.name === 'kickReturns') p.specTd += n(at(v, 'kickReturnTouchdowns'));
        else if (s.name === 'puntReturns') p.specTd += n(at(v, 'puntReturnTouchdowns'));
        else if (s.name === 'defensive') {
          p.defTd = n(at(v, 'defensiveTouchdowns'));
          // TOT = solo + assists, as PropFinder's tackles + assists.
          const tot = num(at(v, 'totalTackles')); const solo = num(at(v, 'soloTackles'));
          p.defTkl = solo; p.defAst = Math.max(0, tot - solo); p.defSacks = num(at(v, 'sacks'));
        } else if (s.name === 'interceptions') { p.specTd += n(at(v, 'interceptionTouchdowns')); p.defInt = num(at(v, 'interceptions')); }
        else if (s.name === 'kicking') {
          p.fgMade = slash(at(v, 'fieldGoalsMade/fieldGoalAttempts'), 0); p.fgAtt = slash(at(v, 'fieldGoalsMade/fieldGoalAttempts'), 1);
          p.xpMade = slash(at(v, 'extraPointsMade/extraPointAttempts'), 0);
          p.kickPts = num(at(v, 'totalKickingPoints')) || 3 * p.fgMade + p.xpMade;
        }
      }
    }
  }
  // The defensive block's touchdowns already hold his interception return, and often his kick return, so the two
  // sources are not added: the larger is his return touchdowns.
  const players = [...byId.values()].map(({ defTd, specTd, ...p }) => ({ ...p, retTd: Math.max(defTd, specTd) })).map((p) => ({ ...p, td: p.rushTd + p.recTd + p.retTd, rushRecYds: p.rushYds + p.recYds, passRushYds: p.passYds + p.rushYds, firstTd: 0 }));
  // The touchdowns per period from the scoring plays (a rushing or a receiving one, as PropFinder's period rows count them):
  // the 1st quarter, the 1st half, the 2nd half with overtime. The period's yards are not in the summary (null above).
  for (const play of j?.scoringPlays || []) {
    if (!isTd(play)) continue;
    const name = tdScorer(play.text);
    const kind = /\bpass\b|reception/i.test(play.text || '') ? 'RecTd' : /\brush\b|\brun\b/i.test(play.text || '') ? 'RushTd' : null;
    const per = Number(play.period?.number);
    if (!name || !kind || !per) continue;
    const team = teamAbbrFromText(play.team?.abbreviation);
    const hit = players.find((p) => p.name === name && p.team === team) || players.find((p) => p.name === name);
    // Only the period fields a market settles on (PERIOD_BLANK) are counted.
    const inc = (p, f) => { if (typeof p[f] === 'number') p[f]++; };
    const bump = (p, k) => { if (!p) return; if (per === 1) inc(p, `q1${k}`); if (per <= 2) inc(p, `h1${k}`); else inc(p, `h2${k}`); };
    bump(hit, kind);
    const passer = kind === 'RecTd' ? String(play.text || '').match(/pass from\s+(.+?)(?:\s*\(|$)/i)?.[1]?.trim() : null;
    if (passer) bump(players.find((p) => p.name === passer && p.team === team) || players.find((p) => p.name === passer), 'PassTd');
  }
  let firstTd = null;
  for (const play of j?.scoringPlays || []) {
    if (!isTd(play)) continue;
    const name = tdScorer(play.text);
    if (!name) continue;
    firstTd = { name, team: teamAbbrFromText(play.team?.abbreviation) };
    const hit = players.find((p) => p.name === name && p.team === firstTd.team) || players.find((p) => p.name === name);
    if (hit) hit.firstTd = 1;
    break;
  }
  return {
    id: String(j?.header?.id || ''), away, home, final: !!st.completed, state: st.state || null, detail: st.shortDetail || st.detail || '',
    awayScore: Number(side('away')?.score ?? 0), homeScore: Number(side('home')?.score ?? 0), players, firstTd,
  };
}

export async function fetchSummary(eventId) {
  const j = await getJson(`${SITE}/summary?event=${encodeURIComponent(eventId)}`);
  return j ? parseSummary(j) : null;
}

/** ESPN's headshot for a player id (the box score gives the ids). */
export const headshotUrl = (espnId) => (espnId ? `https://a.espncdn.com/i/headshots/nfl/players/full/${espnId}.png` : '');

/**
 * ESPN's league injury feed (lib/picks/injury-feed.js; Vincent, 2026-10-31: "do the same for the NFL board"): one dated
 * entry a listed player — the week's practice reports (Active = he cleared, Questionable, Doubtful, Out), the reserve
 * lists (IR, IR designated to return, PUP, NFI, a suspension) — with the word for the game in `NFL_FANTASY`.
 */
export function parseInjuries(j) {
  return parseInjuryFeed(j, { teamAbbr: teamAbbrFromText, fantasy: NFL_FANTASY });
}

/**
 * One team's depth chart (`/teams/<id>/depthcharts`) cut to the quarterbacks: the offense's formation ("3WR 1TE") lists
 * them starter first — { qb: [{ id, name }] }, null when the chart has none. ESPN updates it through the week (Vincent,
 * 2026-11-01: Huntley led the Passing list over Lamar Jackson, who was cleared to play; nothing on the list said who
 * starts, and PropFinder's `fullPosition` numbers the receivers and backs, never the quarterbacks).
 */
export function parseDepthChart(j) {
  for (const f of j?.depthchart || []) {
    const qb = f?.positions?.qb;
    if (!qb?.athletes?.length) continue;
    return { qb: qb.athletes.map((a) => ({ id: a?.id ? String(a.id) : null, name: a?.displayName || a?.fullName || null })).filter((a) => a.name) };
  }
  return null;
}

/** Every team's quarterback order now: { ABBR: { qb } }, the teams ESPN did not answer for left out; null when the teams list fails. */
export async function fetchDepthCharts({ concurrency = 8 } = {}) {
  const t = await getJson(`${SITE}/teams`);
  const teams = (t?.sports?.[0]?.leagues?.[0]?.teams || []).map((x) => x.team).filter((x) => x?.id);
  if (!teams.length) return null;
  const out = {};
  for (let i = 0; i < teams.length; i += concurrency) {
    await Promise.all(teams.slice(i, i + concurrency).map(async (team) => {
      const abbr = teamAbbrFromText(team.abbreviation) || team.abbreviation;
      try {
        const d = parseDepthChart(await getJson(`${SITE}/teams/${team.id}/depthcharts`, { tries: 2 }));
        if (d) out[abbr] = d;
      } catch { /* a team's chart missing leaves its quarterbacks as the pull lists them */ }
    }));
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The league injury feed now, with every team's quarterback order beside it (`depth`, `depthAt`; the board lists the
 * starter alone, lib/nfl/projections.js), or null when ESPN does not answer the feed. A depth read that fails leaves
 * `depth` null.
 */
export async function fetchInjuries() {
  const [j, depth] = await Promise.all([getJson(`${SITE}/injuries`), fetchDepthCharts().catch(() => null)]);
  if (!j) return null;
  return { ...parseInjuries(j), depth: depth || null, depthAt: depth ? new Date().toISOString() : null };
}

