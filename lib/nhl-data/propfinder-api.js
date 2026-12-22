// PropFinder's own API (api.propfinder.app), the one its pages call. Signed in with the
// account's credentials from the environment (PROPFINDER_EMAIL / PROPFINDER_PASSWORD,
// set in Render), it returns per-game skater logs and per-team stats rows; from those
// this module builds exactly what the CSV importer stores (skater per-game rates, team
// and opponent tables with PropFinder's ranks) and the two matchup workbooks the model
// reads, so nothing downstream changes: parsers, storage layout and the model's math.
//
//   GET /NHL/teams                      32 teams; stats[] rows: type Team | Opponent,
//                                       position All | LW | C | RW | D, seasonYear,
//                                       lastNGames (5 / 10 / 15) or the full season,
//                                       raw totals + PropFinder's <stat>Rank fields
//   GET /NHL/players?teamIds=…&hydrate=stats
//                                       players of those teams; stats[] = one row per
//                                       game (REG / PST) with shots, iCF, iFF, scoring
//                                       chances, TOI "mm:ss"; zero fields are omitted
//
// PropFinder's exports (checked against its CSVs): season rates = that season's
// regular-season games; "last 5" = the player's last five games of any type; team
// tables = totals / games played, percentages as given.
//
// The model's two inputs are this season's (Vincent's call, 2026-10-27, twice over: this season's
// rate and this season's table): the season matchup workbook carries, per skater, this season's
// regular-season rates alone from his fifth game (`blendedSeasonRates`, the name kept; last
// season's regular season stands in until then), and the defense blocks each team's
// season-to-date figures as published (`defenseBlocks`; last season's row only until the team's
// first game). The predictor study's shrinkage (docs/shots-goals-predictors.md sections 3 and 9:
// n / (n + 18) shots, n / (n + 40) goals for the skater, games / (games + 15) and (games + 40) for
// the opponent) stays on record there and in no number. The stored CSV-shaped tables
// (`skaterTables`, `teamTables`) stay PropFinder's own numbers.
import * as XLSX from 'xlsx';
import { readJson, writeJson } from '../nhl-store';
import { fetchSchedule } from './api';
import { teamAbbrFromText, teamName } from './teams';
import { normName } from './names';
import { mergeSkaters, mergeTeams, PF_SKATERS, PF_TEAMS, PF_OPPONENTS, PF_OPPONENTS_DAY, OPP_POS, SKATER_TABLES } from './propfinder';
import { seasonYear, STATUS } from './propfinder-csv';
import { ingestMatchupFile, slateMetaPath } from './matchups';
import { todayET } from './util';
import { parseInjuryReport, isOut } from '../picks/injuries';
import { PF_GOALIE_PROPS_PATH, goaliePropsPath, goalieSavesProps } from './goalie-props';
import { skaterPropsPath, skaterPropsOf } from './skater-props';
import { pullPfPages } from './propfinder-pages';

export const PF_API = 'https://api.propfinder.app';
export const PF_PULL_META = 'data/meta/propfinder-pull.json';
// Every team's depth chart from the last pull: a lineup source below the beat writers and NHL.com.
export const PF_DEPTH_PATH = 'data/lineups/propfinder-depth.json';
// PropFinder's injury report from the last pull (live, GET /NHL/v2 — the games payload its pages
// load; lib/picks/injuries.js reads it): { at, date, source, rows: [{ id, name, key, team, pos,
// status, detail }], teams: { ABBR: rows } }. The slate marks every skater on it; the depth-chart
// fallback lineup leaves the players out tonight off the lines.
export const PF_INJURIES_PATH = 'data/propfinder/injuries.json';
const PF_BOOKS = ['draftkings', 'fanduel', 'betmgm', 'caesars', 'fanatics'];
export const SOURCE = 'propfinder-api';
const UA = 'Mozilla/5.0 (nhl-model; +https://ideareels.io)';
// A skater's season row is this season's alone from this many regular-season games (Vincent's
// call, 2026-10-27); until then last season's regular season stands in, when it has 10+ games.
export const SEASON_MIN_GAMES = 5;
export const PRIOR_MIN_GAMES = 10;

export function propfinderConfigured() {
  return !!(process.env.PROPFINDER_EMAIL && process.env.PROPFINDER_PASSWORD);
}

// ── Pure mapping ────────────────────────────────────────────────────────────
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
const byDateDesc = (a, b) => String(b.gameDate || '').localeCompare(String(a.gameDate || ''));

/** "20:59" → 20.98 minutes; "1:02:03" (goalies) → 62.05. */
export function toiMinutes(s) {
  const parts = String(s || '').split(':').map(Number);
  if (parts.some((x) => !Number.isFinite(x))) return 0;
  if (parts.length === 3) return parts[0] * 60 + parts[1] + parts[2] / 60;
  if (parts.length === 2) return parts[0] + parts[1] / 60;
  return 0;
}

const icfOf = (g) => (g.iCF ?? g.totalShots ?? n(g.shots) + n(g.missedShots) + n(g.blockedAtt));
const iffOf = (g) => (g.iFF ?? n(g.shots) + n(g.missedShots));

/** Per-game rates over a list of game rows, in the skater CSV's columns. */
export function gameRates(games) {
  const gp = games.length;
  if (!gp) return null;
  const avg = (f) => r2(games.reduce((s, g) => s + n(f(g)), 0) / gp);
  const sog = avg((g) => g.shots);
  return {
    gp, toi: avg((g) => toiMinutes(g.totalTimeOnIce)), g: avg((g) => g.goals), a: avg((g) => g.assists), pts: avg((g) => g.points),
    sog, isf: sog, icf: avg(icfOf), iff: avg(iffOf), iscf: avg((g) => g.scoringChances), ihdcf: avg((g) => g.highDangerScoringChances),
  };
}

/** PropFinder's team code → the site's abbreviation (LA → LAK, NJ → NJD, SJ → SJS, TB → TBL). */
export function teamAbbr(t) {
  return teamAbbrFromText(t?.code) || teamAbbrFromText(t?.fullName) || null;
}

/**
 * The season the pull describes: the current one once the slate's players have
 * regular-season games in it, else the previous one (September, the preseason and
 * opening night show last season). Team rows alone do not count: PropFinder lists a
 * one-game row for the new season before its regular season has started.
 */
export function activeSeason(players, date) {
  const y = seasonYear(new Date(`${date}T12:00:00Z`));
  const played = (players || []).some((p) => (p.stats || []).some((g) => g.season === y && g.seasonType === 'REG'));
  return played ? y : y - 1;
}

const isSkater = (p) => p.positionGroup !== 'G' && (p.positionAbbreviation || p.position) !== 'G';
const skaterPos = (p) => {
  const pos = String(p.positionAbbreviation || p.position || '').toUpperCase();
  return ['C', 'LW', 'RW', 'D'].includes(pos) ? pos : pos === 'F' ? 'C' : null;
};
const statusTag = (p) => { const s = String(p.status || '').toUpperCase(); return s !== 'ACT' && STATUS.has(s) ? s : null; };

/**
 * A player's game windows, newest first: the season's regular-season games (a player
 * without any yet, early in the season, carries last season's as his prior) and the
 * last 5 games of any type.
 */
export function skaterWindows(p, season) {
  const all = [...(p.stats || [])].sort(byDateDesc);
  const reg = (y) => all.filter((g) => g.season === y && g.seasonType === 'REG');
  const cur = reg(season);
  return {
    season: cur.length ? cur : reg(season - 1),
    seasonOf: cur.length ? season : season - 1,
    l5: all.slice(0, 5),
    l5Home: all.filter((g) => g.isHomeGame).slice(0, 5),
    l5Away: all.filter((g) => !g.isHomeGame).slice(0, 5),
  };
}

/**
 * A skater's season rates as the model reads them (the name kept for the callers): this season's
 * regular-season games alone from his fifth (`SEASON_MIN_GAMES`; Vincent's call, 2026-10-27: this
 * season's rate, no blend into last season's — the study's n / (n + 18), n / (n + 40) shrinkage
 * stays in docs/shots-goals-predictors.md section 3 and in no number). Under five games this
 * season, last season's regular season stands in when it has 10+ games (GP this season's count);
 * without that prior, this season's alone from his first game. Null without a game in either.
 */
export function blendedSeasonRates(p, season) {
  const all = [...(p.stats || [])];
  const reg = (y) => all.filter((g) => g.season === y && g.seasonType === 'REG');
  const cur = reg(season);
  const prev = reg(season - 1);
  if (cur.length >= SEASON_MIN_GAMES || prev.length < PRIOR_MIN_GAMES) return gameRates(cur) || gameRates(prev);
  const held = gameRates(prev);
  return cur.length ? { ...held, gp: cur.length } : held;
}

const WINDOW_OF = { skaters: 'season', skatersL5: 'l5', skatersL5Home: 'l5Home', skatersL5Away: 'l5Away' };

/** The four skater tables (season, L5, L5 home, L5 away) as the CSV inspector would return them. */
export function skaterTables(players, { season, date }) {
  const out = {};
  for (const [key, [windowGames, split]] of Object.entries(SKATER_TABLES)) {
    const rows = [];
    for (const p of players || []) {
      if (!isSkater(p) || !p.name) continue;
      const w = skaterWindows(p, season);
      const rates = gameRates(w[WINDOW_OF[key]]);
      if (!rates) continue;
      rows.push({ name: p.name, pos: skaterPos(p), status: statusTag(p), team: teamAbbr(p.team), ...rates, ...(key === 'skaters' && w.seasonOf !== season ? { seasonOf: w.seasonOf } : {}) });
    }
    out[key] = { kind: 'skaters', season, windowGames, split, date, file: SOURCE, players: rows, error: null };
  }
  return out;
}

// Team CSV column → [API field, per game?]. Percentages are taken as given.
const TEAM_FIELDS = {
  g: ['goals', true], a: ['assists', true], pts: ['points', true], sog: ['shots', true], shPct: ['shootingPct', false],
  hit: ['hits', true], blk: ['blockedShots', true], tk: ['takeaways', true], gv: ['giveaways', true],
  foPct: ['faceoffWinPct', false], ppPct: ['powerplayPct', false], pkPct: ['penaltyKillPct', false],
  sc: ['scoringChances', true], hdc: ['highDangerScoringChances', true], hdg: ['highDangerGoals', true],
};

/** The stats row for a season, type, position and window (null = full season). */
export function pickRow(stats, { season, type, position, lastN = null }) {
  const rows = (stats || []).filter((r) => r.seasonYear === season && r.type === type && r.position === position
    && (lastN ? r.lastNGames === lastN : !r.lastNGames) && n(r.gamesPlayed) > 0);
  // The full season comes as a season-only row ("" type) and, for some positions, as a REG row
  // that also counts playoff games: prefer the season-only one, then the newest.
  rows.sort((a, b) => (a.seasonType === '' ? 0 : 1) - (b.seasonType === '' ? 0 : 1) || String(b.lastUpdated || '').localeCompare(String(a.lastUpdated || '')));
  return rows[0] || null;
}

/**
 * One team's CSV-style row from an API stats row: values per game (or %) and
 * PropFinder's own ranks (its <field>Rank), which is what the exports print. Giveaways
 * are the exception: the API ranks them 1 = fewest, the export 1 = most, so that rank
 * is left for rankRows to fill by value.
 */
// Counting fields the API leaves out of a row when their value is zero (a position held to
// no goals arrives without `goals`): read as 0 on a row with games played, ranked by value.
const ZERO_WHEN_ABSENT = new Set(['g', 'a', 'pts', 'sog', 'hit', 'blk', 'tk', 'gv']);

export function teamRow(abbr, r) {
  const gp = n(r.gamesPlayed);
  const values = {};
  const ranks = {};
  for (const [key, [field, perGame]] of Object.entries(TEAM_FIELDS)) {
    if (r[field] == null) { if (ZERO_WHEN_ABSENT.has(key) && gp > 0) values[key] = 0; continue; }
    values[key] = perGame ? r2(n(r[field]) / gp) : r1(n(r[field]));
    if (key !== 'gv' && n(r[`${field}Rank`]) > 0) ranks[key] = n(r[`${field}Rank`]);
  }
  // Attempts: the exports don't print them, but PropFinder's own defense table does
  // (ICF/G, IFF/G next to ISCF/G); ranks are filled by value in rankRows.
  if (r.shots != null && r.missedShots != null) {
    values.iff = r2((n(r.shots) + n(r.missedShots)) / gp);
    if (r.blockedAtt != null) values.icf = r2((n(r.shots) + n(r.missedShots) + n(r.blockedAtt)) / gp);
  }
  return { abbr, name: teamName(abbr), gp, values, ranks };
}

/** Fills the ranks a table still lacks by value, 1 = highest, ties sharing a rank (like the exports). */
export function rankRows(rows) {
  const keys = [...new Set(rows.flatMap((t) => Object.keys(t.values)))];
  for (const key of keys) {
    if (rows.every((t) => t.values[key] == null || t.ranks[key])) continue;
    const ranked = rows.filter((t) => t.values[key] != null).sort((a, b) => b.values[key] - a.values[key]);
    ranked.forEach((t, i) => { t.ranks[key] = ranked.findIndex((o) => o.values[key] === t.values[key]) + 1 || i + 1; });
  }
  return rows;
}

const TEAM_TABLES = [
  { type: 'Team', position: 'All', lastN: null },
  ...[null, 5, 10, 15].flatMap((lastN) => ['All', ...OPP_POS].map((position) => ({ type: 'Opponent', position, lastN }))),
];

/** Team and opponent tables (full season, last 5, 10 and 15; all positions and per position). */
export function teamTables(teams, { season, date }) {
  const out = [];
  for (const { type, position, lastN } of TEAM_TABLES) {
    const rows = [];
    for (const t of teams || []) {
      const abbr = teamAbbr(t);
      const r = abbr && pickRow(t.stats, { season, type, position, lastN });
      if (r) rows.push(teamRow(abbr, r));
    }
    if (rows.length < 2) continue;
    // The season-only "All" row carries no scoring chances early in a season: the four positions' rows, summed.
    if (type === 'Opponent' && position === 'All') {
      const byPos = OPP_POS.map((pos) => Object.fromEntries((teams || []).map((t) => { const a = teamAbbr(t); const pr = a && pickRow(t.stats, { season, type, position: pos, lastN }); return [a, pr ? teamRow(a, pr).values : null]; })));
      for (const row of rows) {
        for (const key of ['sc', 'hdc', 'hdg']) {
          if (row.values[key] != null) continue;
          const parts = byPos.map((m) => m[row.abbr]?.[key]);
          if (parts.some((v) => v == null)) continue;
          row.values[key] = r2(parts.reduce((s, v) => s + v, 0));
        }
      }
    }
    rankRows(rows);
    out.push({
      kind: 'teams', statsType: type === 'Opponent' ? 'opponent' : 'team', position, season, date, file: SOURCE,
      window: lastN ? `Last ${lastN}` : 'Full Season', windowGames: lastN, split: null, teams: rows, error: null,
    });
  }
  return out;
}

/** A team's per-game allowed figures from an Opponent stats row (unrounded; rounded once stored or blended). */
function allowedPerGame(r) {
  const gp = n(r.gamesPlayed);
  return {
    gp, g: n(r.goals) / gp, a: n(r.assists) / gp, sog: n(r.shots) / gp,
    icf: (n(r.shots) + n(r.missedShots) + n(r.blockedAtt)) / gp, iff: (n(r.shots) + n(r.missedShots)) / gp, iscf: n(r.scoringChances) / gp,
  };
}
const roundCols = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'gp' ? v : r2(v)]));

/**
 * What each team allowed per position per game this season, with ranks (1 = most allowed):
 * PropFinder's season-to-date Opponent rows as published (Vincent's call, 2026-10-27: the
 * opponent on the ice is this season's; the blend into last season's figure at n / (n + 15)
 * and n / (n + 40) that the study fitted stays in docs/shots-goals-predictors.md and in no
 * number). A team without a row this season carries last season's until its first game.
 * GP is this season's games.
 */
export function defenseBlocks(teams, { season }) {
  const positions = ['All', ...OPP_POS];
  const metrics = ['g', 'a', 'sog', 'icf', 'iff', 'iscf'];
  const per = {};
  for (const t of teams || []) {
    const abbr = teamAbbr(t);
    if (!abbr) continue;
    const rows = {};
    for (const pos of positions) {
      const cur = pickRow(t.stats, { season, type: 'Opponent', position: pos });
      const prev = pickRow(t.stats, { season: season - 1, type: 'Opponent', position: pos });
      if (!cur && !prev) continue;
      rows[pos] = roundCols(allowedPerGame(cur || prev));
    }
    if (Object.keys(rows).length) per[abbr] = rows;
  }
  const ranks = {};
  for (const pos of positions) {
    const abbrs = Object.keys(per).filter((a) => per[a][pos]);
    for (const m of metrics) {
      const sorted = [...abbrs].sort((x, y) => per[y][pos][m] - per[x][pos][m]);
      sorted.forEach((a, i) => {
        ranks[a] = ranks[a] || {};
        ranks[a][pos] = ranks[a][pos] || {};
        ranks[a][pos][m] = sorted.findIndex((b) => per[b][pos][m] === per[a][pos][m]) + 1 || i + 1;
      });
    }
  }
  // The parsers read this label and the "Last N Games" one alike.
  return { teams: per, ranks, label: 'Defense (Season)' };
}

const SKATER_HEAD = ['Player', 'Pos', 'GP', 'TOI/G', 'G/G', 'A/G', 'SOG/G', 'ICF/G', 'IFF/G', 'ISCF/G'];
const DEF_HEAD = ['Pos', 'G', 'A', 'SOG', 'ICF', 'IFF', 'ISCF', '', 'G rank', 'A rank', 'SOG rank', 'ICF rank', 'IFF rank', 'ISCF rank'];

/**
 * The season and last-5 matchup workbooks for a slate, one sheet per game
 * ("Penguins @ Flyers"), in the layout of PropFinder's NHL-Goal-Matchups exports:
 * each team's "Skaters (…)" block and "Defense (…)" block.
 */
export function matchupWorkbooks(slate, teams, players, { season, date }) {
  const def = defenseBlocks(teams, { season });
  const byTeam = {};
  for (const p of players || []) {
    if (!isSkater(p) || !p.name) continue;
    const abbr = teamAbbr(p.team);
    if (abbr) (byTeam[abbr] = byTeam[abbr] || []).push(p);
  }
  // The season block carries the blended season rates (see the header); L5 stays the last five games.
  const skaterRows = (abbr, window) => (byTeam[abbr] || [])
    .map((p) => ({ p, r: window === 'season' ? blendedSeasonRates(p, season) : gameRates(skaterWindows(p, season)[window]) }))
    .filter(({ r }) => r)
    .sort((a, b) => b.r.toi - a.r.toi)
    .map(({ p, r }) => [p.name, skaterPos(p), r.gp, r.toi, r.g, r.a, r.sog, r.icf, r.iff, r.iscf]);
  const defRows = (abbr) => ['All', ...OPP_POS].filter((pos) => def.teams[abbr]?.[pos]).map((pos) => {
    const d = def.teams[abbr][pos];
    const rk = def.ranks[abbr]?.[pos] || {};
    return [pos, d.g, d.a, d.sog, d.icf, d.iff, d.iscf, '', rk.g, rk.a, rk.sog, rk.icf, rk.iff, rk.iscf];
  });
  const build = (window, blockLabel) => {
    const wb = XLSX.utils.book_new();
    let sheets = 0;
    for (const g of slate) {
      const rows = [];
      for (const abbr of [g.away, g.home]) rows.push([`${teamName(abbr)} Skaters (${blockLabel})`], SKATER_HEAD, ...skaterRows(abbr, window), []);
      for (const abbr of [g.away, g.home]) rows.push([`${teamName(abbr)} ${def.label}`], DEF_HEAD, ...defRows(abbr), []);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), `${teamName(g.away)} @ ${teamName(g.home)}`.slice(0, 31));
      sheets++;
    }
    return { wb, sheets };
  };
  return {
    season: { ...build('season', 'Season'), name: `NHL-Goal-Matchups-${date}.xlsx` },
    l5: { ...build('l5', 'Last 5 Games'), name: `NHL-Goal-Matchups-${date}-L5.xlsx` },
    defenseLabel: def.label,
    teamsWithSkaters: Object.keys(byTeam).length,
  };
}

/**
 * A team's depth chart (C / LW / RW by depth, LD / RD pairs, G) as the position
 * snapshot's lineup shape: { players: { normName → { name, pos, line, id } }, forwards, pairs }.
 * The slot gives the position (a centre listed at LW2 plays LW), like the NHL.com preview.
 * `absent` (normalised names) are the players the injury report lists out tonight: left off.
 */
export function depthChartLines(team, { absent = null } = {}) {
  const pos = team?.depthChart?.positions;
  if (!pos) return null;
  const players = {};
  const active = (list) => (list || []).filter((p) => p?.full_name && (!p.status || p.status === 'ACT') && !(absent && absent.has(normName(p.full_name))));
  const add = (p, slot, line) => { players[normName(p.full_name)] = { name: p.full_name, pos: slot, line, id: Number(p.reference) || null }; };
  let forwards = 0;
  for (let line = 1; line <= 4; line++) {
    let any = false;
    for (const slot of ['LW', 'C', 'RW']) {
      const p = active(pos[slot]?.players).find((x) => x.depth === line);
      if (p) { add(p, slot, line); any = true; }
    }
    if (any) forwards++;
  }
  let pairs = 0;
  for (let line = 1; line <= 3; line++) {
    let any = false;
    for (const slot of ['LD', 'RD']) {
      const p = active(pos[slot]?.players).find((x) => x.depth === line);
      if (p) { add(p, 'D', line); any = true; }
    }
    if (any) pairs++;
  }
  active(pos.G?.players).forEach((p) => add(p, 'G', p.depth || 1));
  return forwards >= 3 ? { players, forwards, pairs } : null;
}

/**
 * The injury report from the live API, `/NHL/injury-report`: { data: [{ player, team, status, type, date }] }, every team.
 * (Until 2026-12 it rode in the games payload `/NHL/v2`, which PropFinder took down.) { rows, source: 'injury-report' |
 * null, error }: never a throw, the pull goes on without it and the result says why.
 */
export async function fetchInjuryReport(teams, { get = getJson } = {}) {
  const byId = new Map((teams || []).map((t) => [String(t.id), t]));
  const teamOf = (id, code, name) => { const t = id != null ? byId.get(String(id)) : null; return (t && teamAbbr(t)) || teamAbbrFromText(code || name) || null; };
  try {
    const got = await get('/NHL/injury-report');
    const rows = parseInjuryReport(got, { teamOf });
    if (rows.length) return { rows, source: 'injury-report', error: null };
    return { rows: [], source: null, error: `PropFinder answered no injury report (keys: ${got && typeof got === 'object' ? Object.keys(got).join(', ') : 'none'})` };
  } catch (err) {
    return { rows: [], source: null, error: String(err?.message || err) };
  }
}

/**
 * The injury file the pull stores: the fresh report, or, when the call failed or carried none, the stored one kept
 * with the error and `checkedAt` (the file is not per date: an empty report over it drops every chip and puts the
 * players out back on the depth-chart lineups until the next good pull). Pure.
 */
export function injuriesToStore(fresh, stored, { at, date }) {
  if (fresh.error && !fresh.rows.length && stored?.rows?.length) return { ...stored, teams: stored.teams || {}, error: fresh.error, checkedAt: at };
  const teams = {};
  for (const r of fresh.rows) if (r.team) (teams[r.team] ||= []).push(r);
  return { at, date, source: fresh.source, error: fresh.error, rows: fresh.rows, teams };
}

/**
 * The report read again on its own, with the lineups (the slate's pull is at 9:17 AM, and the day's scratches are reported
 * after it: PIT, 2026-12-22, 11 AM). Nothing inside `maxAgeMin` of the last read. Never throws, and never holds the lineups up.
 */
export async function refreshInjuries(date, { maxAgeMin = 20, now = Date.now() } = {}) {
  if (!propfinderConfigured()) return null;
  try {
    const stored = await readJson(PF_INJURIES_PATH);
    if (now - Date.parse(stored?.checkedAt || stored?.at || 0) < maxAgeMin * 60000) return { read: false, count: stored.rows?.length || 0, at: stored.at };
    const fresh = await fetchInjuryReport([], { get: (path) => getJson(path, { timeout: 15000 }) });
    const file = injuriesToStore(fresh, stored, { at: new Date(now).toISOString(), date });
    await writeJson(PF_INJURIES_PATH, file);
    return { read: true, count: file.rows.length, at: file.at, error: file.error };
  } catch (err) {
    return { read: false, error: String(err?.message || err) };
  }
}

// ── The API ─────────────────────────────────────────────────────────────────
function headers(token) {
  return {
    Accept: 'application/json, text/plain, */*', Origin: 'https://propfinder.app', Referer: 'https://propfinder.app/',
    'User-Agent': UA, 'X-PF-Client': 'web/ideareels',
    ...(token ? { Cookie: `accessToken=${token}`, Authorization: `Bearer ${token}` } : {}),
  };
}

/** The access token from a sign-in response: in its JSON (accessToken / token …) or its Set-Cookie. */
export function tokenFromLogin(body, setCookie = '') {
  const find = (o, depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 3) return null;
    for (const k of ['accessToken', 'access_token', 'token', 'jwt']) if (typeof o[k] === 'string' && o[k].length > 20) return o[k];
    for (const v of Object.values(o)) { const t = find(v, depth + 1); if (t) return t; }
    return null;
  };
  const m = String(setCookie || '').match(/accessToken=([^;,\s]+)/);
  return find(body) || (m ? decodeURIComponent(m[1]) : null);
}

/** Expiry of a JWT in ms, or null. */
export function tokenExpiry(token) {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return Number.isFinite(payload?.exp) ? payload.exp * 1000 : null;
  } catch { return null; }
}

let session = null; // { token, exp } for this server process

async function signIn() {
  const res = await fetch(`${PF_API}/identity/authenticate`, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: { ...headers(null), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.PROPFINDER_EMAIL, password: process.env.PROPFINDER_PASSWORD }),
  });
  if (!res.ok) throw new Error(`PropFinder sign-in failed (${res.status})`);
  const body = await res.json().catch(() => null);
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie().join(', ') : res.headers.get('set-cookie') || '';
  const token = tokenFromLogin(body, cookies);
  if (!token) throw new Error('PropFinder sign-in returned no access token');
  session = { token, exp: tokenExpiry(token) || Date.now() + 30 * 60 * 1000 };
  return session.token;
}

async function token({ fresh = false } = {}) {
  if (!fresh && session && session.exp - Date.now() > 5 * 60 * 1000) return session.token;
  return signIn();
}

/** Signed-in GET against api.propfinder.app, shared with the NFL pull (lib/nfl/propfinder-nfl.js). */
export async function pfGetJson(path, opts) { return getJson(path, opts); }

async function getJson(path, { retry = true, timeout = 90000 } = {}) {
  const res = await fetch(`${PF_API}${path}`, { headers: headers(await token()), cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  if ((res.status === 401 || res.status === 403) && retry) {
    await token({ fresh: true });
    return getJson(path, { retry: false, timeout });
  }
  if (!res.ok) throw Object.assign(new Error(`PropFinder ${res.status} for ${path.split('?')[0]}`), { status: res.status });
  return res.json();
}

const chunks = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, (i + 1) * size));

/** The players call's path for a chunk of team ids. */
export const playersPath = (ids, { hydrate = 'stats', books = null, oddsOnly = true } = {}) => `/NHL/players?${ids.map((id) => `teamIds=${encodeURIComponent(id)}`).join('&')}&hydrate=${hydrate}${oddsOnly ? '&withOddsOnly=true' : ''}${books?.length ? `&${books.map((b) => `sportsbooks=${encodeURIComponent(b)}`).join('&')}` : ''}`;

/** The books' own prices for today's games: every item of the named books, one a book, a side and a line. */
export const bookOddsPath = (books = PF_BOOKS) => `/NHL/odds?${books.map((b) => `sportsbooks=${encodeURIComponent(b)}`).join('&')}`;

/**
 * The players with the books' own items on them (Vincent, 2026-12-07: FanDuel had Parayko to score at +1300, the site
 * +600 from Hard Rock). The players call answers one item a market whatever books it is asked for — PropFinder's pick
 * of a price, most often a pick'em product's — and GET /NHL/odds?sportsbooks=… lists every named book's items in the
 * same shape with a `playerId` (seen through the probe route 2026-12-07: 2,992 items for a four-game slate, FanDuel's
 * anytime price on 17 of Colorado's 18). Each item goes on its player's `odds` beside the ones he came with, once (by
 * item id), and only for the game his own items are for when he has any, so a pull for another date takes nothing from
 * today's list. Pure. { players, added, books: { name: items } }.
 */
export function withBookOdds(players, items) {
  const by = new Map();
  for (const o of Array.isArray(items) ? items : []) {
    if (!o || typeof o !== 'object' || o.playerId == null) continue;
    if (!by.has(o.playerId)) by.set(o.playerId, []);
    by.get(o.playerId).push(o);
  }
  let added = 0; const books = {};
  const out = (players || []).map((p) => {
    const mine = by.get(p?.id ?? p?.playerId);
    if (!mine?.length) return p;
    const own = Array.isArray(p.odds) ? p.odds : [];
    const seen = new Set(own.map((o) => o?.id).filter((v) => v != null));
    const games = new Set(own.map((o) => o?.gameId).filter(Boolean));
    const extra = mine.filter((o) => !seen.has(o.id) && (!games.size || !o.gameId || games.has(o.gameId)));
    if (!extra.length) return p;
    for (const o of extra) { added += 1; const b = String(o.sportsbook || 'unnamed'); books[b] = (books[b] || 0) + 1; }
    return { ...p, odds: [...own, ...extra] };
  });
  return { players: out, added, books };
}

/**
 * The slate's players, asked as the shared pull asks (lib/picks/propfinder.js pullSlate): the odds by name and the
 * books by name, since `hydrate=stats` alone answers without any odds array (no saves line, shots ladder or anytime
 * price was ever stored from it) and the call without `sportsbooks=` answers one pick'em product's overs. A call the
 * API refuses is asked again without the books, then with the plain hydrate; an answer without a single player (a
 * slate not priced yet) is asked again for the whole roster. { players, hydrate, oddsBooksSent, roster }; throws
 * when every call is refused.
 */
export async function fetchSlatePlayers(ids, { get = getJson } = {}) {
  let books = PF_BOOKS;
  const ask = async (hydrate, oddsOnly) => {
    const out = [];
    for (const ch of chunks(ids, 8)) { const got = await get(playersPath(ch, { hydrate, books, oddsOnly })); if (Array.isArray(got)) out.push(...got); }
    return out;
  };
  const firstAnswer = async (oddsOnly) => {
    for (const hydrate of ['stats,odds,lastLines', 'stats']) {
      try { return { players: await ask(hydrate, oddsOnly), hydrate }; }
      catch (err) {
        // Only a refusal (4xx) is worth a weaker ask; a timeout or a 5xx fails the pull, which the hourly reads retry.
        if (!(err?.status >= 400 && err?.status < 500)) throw err;
        console.error(`[propfinder-api] players?hydrate=${hydrate}${books ? ' with the books' : ''} refused:`, err?.message || err);
        if (!books) continue;
        books = null;
        try { return { players: await ask(hydrate, oddsOnly), hydrate }; } catch (err2) { if (!(err2?.status >= 400 && err2?.status < 500)) throw err2; console.error(`[propfinder-api] players?hydrate=${hydrate} refused:`, err2?.message || err2); }
      }
    }
    return null;
  };
  let got = await firstAnswer(true);
  let roster = false;
  if (got && !got.players.length) { const all = await firstAnswer(false); if (all?.players.length) { got = all; roster = true; } }
  if (!got) throw new Error('PropFinder refused every NHL players call');
  return { ...got, oddsBooksSent: !!books, roster };
}

/**
 * Pull PropFinder for a slate date: the team tables (32 teams), the skaters of the
 * teams playing, then store the CSV-equivalent tables and the two matchup workbooks
 * (through the same ingest the uploads use, so the defense table and the PropFinder
 * spellings update too). Records the outcome in data/meta/propfinder-pull.json.
 */
export async function pullPropfinder(date, { source = SOURCE } = {}) {
  const at = new Date().toISOString();
  const done = async (result) => { await writeJson(PF_PULL_META, { at, date, ...result }); return { at, date, ...result }; };
  if (!propfinderConfigured()) return { ok: false, at, date, skipped: 'PropFinder credentials are not configured (PROPFINDER_EMAIL / PROPFINDER_PASSWORD)' };
  try {
    const schedule = await fetchSchedule(date);
    const slate = schedule.map((g) => ({ away: g.away, home: g.home })).filter((g) => g.away && g.home);
    if (!slate.length) return done({ ok: false, skipped: 'no games on this date' });

    const teams = await getJson('/NHL/teams');
    if (!Array.isArray(teams) || !teams.length) throw new Error('PropFinder returned no teams');
    const byAbbr = {};
    for (const t of teams) { const a = teamAbbr(t); if (a) byAbbr[a] = t; }
    const slateAbbrs = [...new Set(slate.flatMap((g) => [g.away, g.home]))];
    const missingTeams = slateAbbrs.filter((a) => !byAbbr[a]);
    const ids = slateAbbrs.map((a) => byAbbr[a]?.id).filter(Boolean);
    const { players: listed, hydrate, oddsBooksSent, roster } = await fetchSlatePlayers(ids);
    // The books' own prices on them (withBookOdds); a refused or failed read keeps the items the players came with.
    let bookOdds = { added: 0, books: {}, error: null };
    let players = listed;
    try { const got = withBookOdds(listed, await getJson(bookOddsPath())); players = got.players; bookOdds = { added: got.added, books: got.books, error: null }; }
    catch (err) { bookOdds.error = String(err?.message || err); console.error('[propfinder-api] /NHL/odds failed:', bookOdds.error); }
    // No player at all: a failed pull, never last season's defense and empty skater blocks stored as the slate's
    // (activeSeason answers last season without players, and the hourly reads retry only a slate without its workbooks).
    if (!players.length) throw new Error('PropFinder returned no players for the slate');
    const season = activeSeason(players, date);

    // The goalies' saves lines (the odds-only call lists the goalies with their props): stored for the slate,
    // the Saves table on Best bets reads the edge over them (lib/nhl-data/goalie-props.js).
    const goalieProps = goalieSavesProps(players, { teamOf: (p) => teamAbbr(p.team) });
    await writeJson(PF_GOALIE_PROPS_PATH, { at, date, source, ...goalieProps });
    // …and kept by date, so a past night's lines stay readable (the Saves table of that date, its grading).
    await writeJson(goaliePropsPath(date), { at, date, source, ...goalieProps });
    // The skaters' shots ladders and anytime-goal prices, stored per slate: the board reads the edge at them and the
    // scorecard grades it night by night (lib/nhl-data/skater-props.js, edge-pure.js).
    const skaterProps = skaterPropsOf(players, { teamOf: (p) => teamAbbr(p.team) });
    await writeJson(skaterPropsPath(date), { at, date, source, bookOdds, ...skaterProps });

    const skaters = {};
    for (const [key, info] of Object.entries(skaterTables(players, { season, date }))) {
      if (!info.players.length) continue;
      const path = PF_SKATERS(season, info.windowGames, info.split);
      const { file, changed } = mergeSkaters(await readJson(path), info, { fileName: `PropFinder API · ${key} · ${date}`, source, at });
      await writeJson(path, file);
      skaters[key] = changed;
    }
    let teamTableCount = 0;
    for (const info of teamTables(teams, { season, date })) {
      const path = info.statsType === 'opponent' ? PF_OPPONENTS(season, info.position, info.windowGames) : PF_TEAMS(season);
      const { file } = mergeTeams(await readJson(path), info, { fileName: `PropFinder API · ${info.statsType} ${info.position} ${info.window} · ${date}`, source, at });
      await writeJson(path, file);
      if (info.statsType === 'opponent') await writeJson(PF_OPPONENTS_DAY(date, season, info.position, info.windowGames), file);
      teamTableCount++;
    }

    // The injury report, live: stored for the slate (every skater on it is marked), and the players it
    // lists out tonight are left off the depth-chart lineups below.
    const fresh = await fetchInjuryReport(teams);
    const injuries = injuriesToStore(fresh, fresh.error && !fresh.rows.length ? await readJson(PF_INJURIES_PATH) : null, { at, date });
    const injByTeam = injuries.teams;
    await writeJson(PF_INJURIES_PATH, injuries);
    const slateInj = injuries.rows.filter((r) => slateAbbrs.includes(r.team));
    const injuryMeta = { source: injuries.source, count: injuries.rows.length, slate: slateInj.length, out: slateInj.filter((r) => isOut(r.status)).length, error: injuries.error, ...(injuries.checkedAt ? { carried: injuries.at } : {}) };

    // Depth charts for all 32 teams: the lineup fallback when no tweet or preview exists yet.
    const depth = { at, date, source: 'PropFinder depth chart', teams: {} };
    for (const t of teams) {
      const a = teamAbbr(t);
      const absent = a ? new Set((injByTeam[a] || []).filter((r) => isOut(r.status)).map((r) => r.key)) : null;
      const lines = a && depthChartLines(t, { absent });
      if (lines) depth.teams[a] = { ...lines, meta: { source: 'propfinder', at, absent: absent ? [...absent] : [] } };
    }
    await writeJson(PF_DEPTH_PATH, depth);

    const books = matchupWorkbooks(slate, teams, players, { season, date });
    const files = {};
    for (const kind of ['season', 'l5']) {
      const buffer = XLSX.write(books[kind].wb, { type: 'buffer', bookType: 'xlsx', compression: true });
      files[kind] = await ingestMatchupFile({ buffer, fileName: books[kind].name, date, source });
    }
    const result = await done({
      ok: true, season, hydrate, oddsBooksSent, ...(roster ? { roster: true } : {}), games: slate.length, teams: slateAbbrs.length, missingTeams, players: players.length,
      teamsWithSkaters: books.teamsWithSkaters, skaters, teamTables: teamTableCount, defense: books.defenseLabel, depthCharts: Object.keys(depth.teams).length, injuries: injuryMeta, goalieProps: { goalies: goalieProps.goalies.length, withLines: goalieProps.withLines }, skaterProps: { skaters: skaterProps.skaters.length, withSog: skaterProps.withSog, withGoal: skaterProps.withGoal }, bookOdds, files,
    });
    // PropFinder's cheat-sheet pages, kept for grading: after the pull is stored, so nothing here can cost the model its inputs.
    const pages = await pullPfPages(date, { get: getJson, players, season, source, starts: schedule.map((g) => g.startTimeUTC).filter(Boolean) });
    return { ...result, pages };
  } catch (err) {
    console.error('[propfinder-api] pull failed:', err);
    return done({ ok: false, error: String(err?.message || err) });
  }
}

/**
 * Pull only when the slate's matchup workbooks are still missing (and not tried in
 * the last `minGapMin`): the hourly lineup reads call this so a failed morning pull
 * is retried without hammering PropFinder.
 */
export async function ensurePropfinderSlate(date, { minGapMin = 30 } = {}) {
  if (!propfinderConfigured() || date < todayET()) return null;
  const meta = await readJson(slateMetaPath(date));
  if (meta?.files?.season && meta?.files?.l5) return null;
  const last = await readJson(PF_PULL_META);
  if (last?.date === date && last.at && Date.now() - Date.parse(last.at) < minGapMin * 60 * 1000) return { ok: false, skipped: 'tried recently' };
  return pullPropfinder(date);
}
