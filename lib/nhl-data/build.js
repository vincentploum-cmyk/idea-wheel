// Builds the model's optional input workbooks from the stored NHL data, in the
// exact layouts the model's existing parsers already read. The model itself
// is unchanged: these files simply replace the hand-made uploads.
import * as XLSX from 'xlsx';
import { positionsPath, lineupRowsFromSnapshot } from './positions';
import { readJson } from '../nhl-store';
import { gamesPath, lineupsPath, rowsPath, rowObj } from './ingest';
import { teamName, teamFull } from './teams';
import { loadDisplayNames } from './names';
import { loadMoneyPuck } from './moneypuck';
import { loadPlayers } from './rosters';
import { isPlayoffGame } from './util';
import { seasonYearOf } from './picks-pure';

// Bumped whenever a builder's output changes (a layout fix, a new column), so the auto run's
// fingerprint changes with it and the next lineup read re-runs the model on the new files
// instead of reporting "inputs unchanged".
export const BUILDERS_VERSION = 6;   // 6: a two-forward line's placeholder sits in its empty slot (a C + RW line read as LW + C); 5: a two-forward line reaches the model with a placeholder third name (an 11-forward night; its forwards were out of the run); 4: the history and home / away inputs are this season's games alone (the split from five games at each venue)

/** The stored rows of the season `asOf` falls in: this season alone (Vincent's call, 2026-10-27, Kaprizov's case: an injury-cut
 *  season last year says nothing about this one). */
const thisSeason = (rows, asOf) => { const y = seasonYearOf(asOf); return rows.filter((r) => seasonYearOf(r.date) === y); };

const round = (v, d = 2) => (Number.isFinite(v) ? +v.toFixed(d) : 0);
const avg = (arr, k) => (arr.length ? arr.reduce((s, r) => s + (Number(r[k]) || 0), 0) / arr.length : 0);

function book(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name.slice(0, 31));
  }
  return wb;
}

/**
 * A workbook whose sheets are made on first access and dropped after: SheetJS keeps a
 * JS object per cell, so a season of history (50k rows, ~130 sheets) built eagerly is
 * ~100 MB of heap, while the parsers and the writer only ever read one sheet at a time.
 * `sheets` maps sheet name → () => rows (array of arrays). The last sheet made is kept,
 * since the writer reads the same sheet more than once.
 */
export function lazyBook(sheets) {
  const names = Object.keys(sheets);
  const wb = { SheetNames: names.map((n) => n.slice(0, 31)), Sheets: {} };
  let last = null;
  names.forEach((name, i) => {
    Object.defineProperty(wb.Sheets, wb.SheetNames[i], {
      enumerable: true,
      get() {
        if (last?.name === name) return last.ws;
        const ws = XLSX.utils.aoa_to_sheet(sheets[name]());
        last = { name, ws };
        return ws;
      },
    });
  });
  return wb;
}

/** Workbook → .xlsx bytes. SheetJS stores the zip entries uncompressed unless asked;
 *  compressed, a season of history is ~6 MB instead of ~20 (the store's limit is 15). */
export function toBuffer(wb) {
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
}

function seasonsFor(date) {
  // NHL seasons run Oct→Jun; the season id is e.g. 20252026.
  const d = new Date(`${date}T12:00:00Z`);
  const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return [`${y}${y + 1}`, `${y - 1}${y}`];
}

// Converting ~50k rows to objects is the slow part; keep the result for the
// same season files (identity from the read cache) and asOf.
const rowsMemo = new Map();
const ROWS_MEMO_MAX = 2; // each entry is a season of row objects (tens of MB); the server has 512 MB
const rowsInflight = new Map(); // asOf → the load under way, shared by requests that arrive together

/**
 * The row objects of the two season files before `asOf`, date order: this season's rows whole
 * (in April–June the playoffs under way are the data), last season's regular season only — its
 * playoff rows (`isPlayoffGame`, the game id's type digits) are left out of every base, since a
 * Cup run is the last twenty games a skater and a defense have on record in October and reads
 * over to nothing (Vincent's call, 2026-10-27).
 */
export function rowsBefore([cur, prev], asOf) {
  const rows = [
    ...(cur?.rows || []).filter((r) => r[0] < asOf),
    ...(prev?.rows || []).filter((r) => r[0] < asOf && !isPlayoffGame(r[1])),
  ].map(rowObj);
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return rows;
}

/** Skater-game rows strictly before `asOf` (no look-ahead): this season's and last season's regular
 *  season (`rowsBefore`). The same array comes back while the stored seasons are unchanged (every table
 *  derived from it is kept per array). */
export function loadRows(asOf) {
  if (rowsInflight.has(asOf)) return rowsInflight.get(asOf);
  const load = loadRowsNow(asOf);
  rowsInflight.set(asOf, load);
  load.then(() => rowsInflight.delete(asOf), () => rowsInflight.delete(asOf));
  return load;
}

async function loadRowsNow(asOf) {
  const [cur, prev] = seasonsFor(asOf);
  const files = await Promise.all([readJson(rowsPath(cur)), readJson(rowsPath(prev))]);
  // The key carries each file's updatedAt, so the memo need not pin the raw files
  // (a second copy of every row) to know it is current.
  const key = `${asOf}|${files.map((f) => f?.updatedAt || '-').join('|')}`;
  const hit = rowsMemo.get(key);
  if (hit) return hit.rows;
  const rows = rowsBefore(files, asOf);
  if (rowsMemo.size >= ROWS_MEMO_MAX) rowsMemo.delete(rowsMemo.keys().next().value);
  rowsMemo.set(key, { rows });
  return rows;
}

// ── Box scores (per-game sheets, same layout as "Box Scores <date>.xlsx") ──
export async function buildBoxScores(date) {
  const [file, names] = await Promise.all([readJson(gamesPath(date)), loadDisplayNames()]);
  const games = file?.games || [];
  if (!games.length) return null;
  const nm = (s) => names.display[s.id] || s.name;
  const header = (label) => [label, 'G', 'A', '+/-', 'S', 'SM', 'BS', 'PN', 'PIM', 'HT', 'TK', 'GV', 'SHFT', 'TOI', 'PPTOI', 'SHTOI'];
  const line = (s) => [nm(s), s.g, s.a, s.pm, s.sog, Math.max(0, s.iff - s.isf), s.blk, s.pim ? 1 : 0, s.pim, s.hits, s.tk, s.gv, s.shifts, s.toi, '', ''];
  const sheets = games.map((g) => {
    const rows = [];
    for (const abbr of [g.away.abbrev, g.home.abbrev]) {
      const sk = g.skaters.filter((s) => s.team === abbr);
      rows.push([teamFull(abbr)], ['Time On Ice', 'Faceoffs']);
      // Forwards and defensemen as the box score lists them: a defenseman the lineup had up front (Hedman at RW2, TBL,
      // 2026-12-13; slot-fit.js) stays in the model's defensemen block.
      const isD = (s) => (s.boxPos ?? s.pos) === 'D';
      rows.push(header('forwards'), ...sk.filter((s) => !isD(s)).map(line));
      rows.push(header('defensemen'), ...sk.filter(isD).map(line));
      rows.push([], ['goalies']);
      for (const gk of g.goalies.filter((x) => x.team === abbr && x.toi > 0)) {
        rows.push([gk.name], ['SA', 'GA'], [gk.sa, gk.ga]);
      }
      // The model's parser (parseBoxScoresWorkbook) takes any non-empty first cell with 'forwards' up to 7 rows
      // below it as a team name: five blank rows keep the last goalie row (or 'goalies' itself) out of the next
      // team's reach, or the home team's skaters were filed under "goalies".
      rows.push([], [], [], [], []);
    }
    return [`${g.away.abbrev} @ ${g.home.abbrev}`, rows];
  });
  return { wb: book(sheets), games: games.length, name: `Box Scores ${date}.xlsx` };
}

// ── Lineups (single sheet of preview text rows) ─────────────────────────────
export async function buildLineups(date) {
  // The position snapshot already merged NHL.com's preview with the beat writers' lines
  // (newest wins); fall back to the raw preview rows for dates without a snapshot.
  const [snap, names] = await Promise.all([readJson(positionsPath(date)), loadDisplayNames().catch(() => ({ display: {} }))]);
  const fromSnap = [];
  let covered = 0;
  for (const g of Object.values(snap?.games || {})) {
    for (const abbr of [g.away, g.home]) {
      const rows = lineupRowsFromSnapshot(abbr, g.teams?.[abbr], names.display);
      if (rows.length) { fromSnap.push(...rows); covered++; }
    }
  }
  if (fromSnap.length) {
    return { wb: book([['Sheet1', fromSnap.map((r) => [r])]]), games: Math.ceil(covered / 2), teams: covered, name: `Lineups ${date}.xlsx`, fetchedAt: snap.updatedAt || null };
  }
  const file = await readJson(lineupsPath(date));
  const games = (file?.games || []).filter((g) => g.rows?.length);
  if (!games.length) return null;
  const rows = games.flatMap((g) => g.rows.map((r) => [r]));
  return { wb: book([['Sheet1', rows]]), games: games.length, name: `Lineups ${date}.xlsx`, fetchedAt: file.fetchedAt };
}

// ── Pace: MoneyPuck's team pace in the pace workbook's layout ─────────────────
// The model's pace parser reads a per-player export (name in column C, TOI in F, a pace
// proxy in column BM = index 64; sheets "Pace Season" / "Pace L10") and averages the
// players' values into one number per team, then uses only the ratio of a team's number
// to the league average. MoneyPuck's team pace (shot attempts for + against per 60, the
// teams.htm table) is written for every rostered skater of the team, halved so it sits in
// the parser's accepted range; the ratio is what it was.
const PACE_COLS = 65;
export async function buildPace(date) {
  const [mp, ref, names] = await Promise.all([loadMoneyPuck(), loadPlayers(), loadDisplayNames().catch(() => ({ display: {} }))]);
  const all = mp.teams?.situations?.all;
  if (!all) return null;
  const paceOf = (abbr) => { const t = all[abbr]; const v = t?.pace60 ?? (t?.cf60 != null && t?.ca60 != null ? t.cf60 + t.ca60 : null); return v != null ? round(v / 2, 2) : null; };
  const header = new Array(PACE_COLS).fill('');
  header[0] = 'Team'; header[2] = 'Player'; header[5] = 'TOI'; header[64] = 'Pace';
  const rows = [header];
  let teams = 0;
  for (const abbr of Object.keys(all).sort()) {
    const pace = paceOf(abbr);
    if (pace == null) continue;
    const players = Object.values(ref.players).filter((p) => p.onRoster && !p.excluded && p.team === abbr && p.pos !== 'G');
    if (!players.length) continue;
    teams++;
    for (const p of players) {
      const r = new Array(PACE_COLS).fill('');
      r[0] = abbr; r[2] = (p.id != null && names.display?.[p.id]) || p.name; r[5] = 15; r[64] = pace;
      rows.push(r);
    }
  }
  if (!teams) return null;
  return { wb: book([['Pace Season', rows]]), name: `NHL Pace Stats ${date}.xlsx`, teams, updatedAt: mp.teams.updatedAt || null, year: mp.teams.year || null, source: 'MoneyPuck.com' };
}

// ── Historical profiles: every skater game vs each opponent, by position, this season ───
export async function buildHistorical(asOf, { days = 365 } = {}) {
  const since = new Date(`${asOf}T12:00:00Z`);
  since.setUTCDate(since.getUTCDate() - days);
  const from = since.toISOString().slice(0, 10);
  const [all, names] = await Promise.all([loadRows(asOf), loadDisplayNames()]);
  const rows = thisSeason(all, asOf).filter((r) => r.date >= from);
  if (!rows.length) return null;
  const groups = {};
  for (const r of rows) {
    const key = `${r.pos} ${teamName(r.opp)}`;
    (groups[key] = groups[key] || []).push(r);
  }
  const head = ['Date', 'W/L', 'H/A', 'Player', 'Line', 'totalTimeOnIce', 'goals', 'AST', 'PTS', 'shots', 'hits', 'blockedShots'];
  // One row per skater game. The hand-made files carried a second, near-empty row per
  // game holding the position; the model's parser skips rows without a date, and the
  // position is already in the sheet name, so it is left out (half the cells).
  // Each sheet is made when the parser or the writer asks for it (lazyBook): the groups
  // only hold references to the stored rows, so the workbook costs one sheet at a time.
  const games = new Set(rows.map((r) => r.gameId)).size;
  const sheets = {};
  for (const key of Object.keys(groups).sort()) {
    const list = groups[key].sort((a, b) => (a.date < b.date ? 1 : -1));
    sheets[key] = () => [head, ...list.map((r) => [r.date, r.result, r.venue, names.display[r.playerId] || r.name, 'N/A', r.toi, r.g, r.a, r.g + r.a, r.sog, r.hits, r.blk])];
  }
  return { wb: lazyBook(sheets), games, name: `Historical Profiles ${asOf}.xlsx`, from };
}

// ── Player home/away stats (74 columns, same layout as "Player stats *.xlsx") ─
// The model's parser (parsePlayerHomeAway) reads the team from column 5, the two shot bases
// from 6 and 7 and the first stat block from 8: there are five columns before the team, the
// fifth unused. Writing one fewer shifts every field by one (the away shot base becomes the
// games-played count, goals read as shots, time on ice as goals), which is how a 0.2-shot
// defenseman once projected at 60% for 3+ shots.
function split(games) {
  const n = games.length;
  return {
    gp: n,
    toi: round(avg(games, 'toi')),
    g: round(avg(games, 'g')),
    sog: round(avg(games, 'sog')),
    isf: round(avg(games, 'isf')),
    icf: round(avg(games, 'icf')),
    iff: round(avg(games, 'iff')),
    iscf: round(avg(games, 'iscf')),
    ihdcf: round(avg(games, 'ihdcf')),
  };
}

function form(base, l5) {
  const delta = round(l5.sog - base.sog);
  const capped = Math.max(-1, Math.min(1, delta));
  const apply = l5.gp >= 3 ? 1 : 0;
  const adjust = round(capped * apply);
  return { delta, capped: round(capped), apply, adjust, basePlus: round(base.sog + adjust) };
}

/**
 * This season's games alone (Vincent's call, 2026-10-27). A skater is written once he has `minGames`
 * at each venue this season; before that he is left out and the model falls back to his season row
 * (`venueBaseSource: 'season fallback'`), since the model reads the venue split in place of his season
 * goal rate and a two-game split is not a rate.
 */
export async function buildPlayerStats(asOf, { window = 82, minGames = 5 } = {}) {
  const [all, names] = await Promise.all([loadRows(asOf), loadDisplayNames()]);
  const ref = { players: names.players };
  const rows = thisSeason(all, asOf);
  if (!rows.length) return null;
  const byPlayer = {};
  for (const r of rows) (byPlayer[r.playerId] = byPlayer[r.playerId] || []).push(r);

  const groupRow = [null, null, null, null, null, null, null, null,
    ...Array(9).fill('All (home+away)'), ...Array(9).fill('All away'), ...Array(9).fill('All Home'),
    ...Array(14).fill('Home L5'), ...Array(14).fill('Away L5'), ...Array(11).fill('Home + Away L5')];
  const statHead = ['GP', 'TOI/G', 'G/G', 'SOG/G', 'ISF/G', 'ICF/G', 'IFF/G', 'ISCF/G', 'IHDCF/G'];
  const headRow = ['PLAYER', 'Position', 'col_2', 'col_3', 'col_4', 'Team', 'Base_Shots_Home', 'Base_Shots_Away',
    ...statHead, ...statHead, ...statHead,
    'GP', 'TOI/G', 'G/G', 'SOG/G', 'Form_Delta_Home', 'Form_Delta_Home_Capped', 'Form_Apply_Home', 'Form_Adjust_Home', 'BasePlusForm_Home', 'ISF/G', 'ICF/G', 'IFF/G', 'ISCF/G', 'IHDCF/G',
    'GP', 'TOI/G', 'G/G', 'SOG/G', 'Form_Delta_Away', 'Form_Delta_Away_Capped', 'Form_Apply_Away', 'Form_Adjust_Away', 'BasePlusForm_Away', 'ISF/G', 'ICF/G', 'IFF/G', 'ISCF/G', 'IHDCF/G',
    ...statHead, 'Base_Shots_Home_L5', 'Base_Shots_Away_L5'];
  const stats = (s) => [s.gp, s.toi, s.g, s.sog, s.isf, s.icf, s.iff, s.iscf, s.ihdcf];

  const out = [];
  for (const list of Object.values(byPlayer)) {
    const recent = list.slice(-window);
    if (recent.filter((r) => r.venue === 'H').length < minGames || recent.filter((r) => r.venue === 'A').length < minGames) continue;
    const info = ref.players[recent[0].playerId];
    if (info?.excluded) continue;
    // Current team/position/name from the roster database (handles trades and overrides).
    const last = { ...recent[recent.length - 1], ...(info?.team ? { team: info.team } : {}), ...(info?.pos && info.pos !== 'G' ? { pos: info.pos } : {}), ...(names.display[recent[0].playerId] ? { name: names.display[recent[0].playerId] } : {}) };
    const home = recent.filter((r) => r.venue === 'H');
    const away = recent.filter((r) => r.venue === 'A');
    const all = split(recent);
    const h = split(home);
    const a = split(away);
    const h5 = split(home.slice(-5));
    const a5 = split(away.slice(-5));
    const l5 = split(recent.slice(-5));
    const fh = form(h, h5);
    const fa = form(a, a5);
    out.push({
      sog: all.sog,
      row: [
        `${last.name} ${last.pos}`, last.pos.length === 1 ? ` ${last.pos}` : last.pos, `${last.name} `, last.name, null, teamName(last.team),
        h.sog, a.sog,
        ...stats(all), ...stats(a), ...stats(h),
        h5.gp, h5.toi, h5.g, h5.sog, fh.delta, fh.capped, fh.apply, fh.adjust, fh.basePlus, h5.isf, h5.icf, h5.iff, h5.iscf, h5.ihdcf,
        a5.gp, a5.toi, a5.g, a5.sog, fa.delta, fa.capped, fa.apply, fa.adjust, fa.basePlus, a5.isf, a5.icf, a5.iff, a5.iscf, a5.ihdcf,
        ...stats(l5), h5.sog, a5.sog,
      ],
    });
  }
  out.sort((x, y) => y.sog - x.sog);
  return { wb: book([['Sheet1', [groupRow, headRow, ...out.map((o) => o.row)]]]), players: out.length, name: `Player stats ${asOf}.xlsx` };
}

// ── Defense rankings from the latest PropFinder defense blocks per team ────
const RANK_TABS = ['All', 'RW', 'LW', 'C', 'D'];
const RANK_KEYS = ['Goals/G', 'Assists/G', 'Shots/G', 'iCF/G', 'iFF/G', 'iSCF/G'];

export async function buildRankings() {
  const file = await readJson('data/defense/latest.json');
  const teams = file?.teams || {};
  const abbrs = Object.keys(teams);
  if (abbrs.length < 2) return null;
  const sheets = RANK_TABS.map((tab) => {
    const list = abbrs
      .map((abbr) => ({ abbr, v: teams[abbr].rows?.[tab] }))
      .filter((t) => Array.isArray(t.v));
    const ranks = RANK_KEYS.map((_, k) => {
      const sorted = [...list].sort((x, y) => (y.v[k] || 0) - (x.v[k] || 0));
      const r = {};
      sorted.forEach((t, i) => {
        const firstEqual = sorted.findIndex((s) => (s.v[k] || 0) === (t.v[k] || 0));
        r[t.abbr] = firstEqual + 1 || i + 1;
      });
      return r;
    });
    const ordered = [...list].sort((x, y) => (y.v[2] || 0) - (x.v[2] || 0));
    const rows = [
      [`NHL Defense Rankings — ${tab} (built from the stored PropFinder defense blocks, ${file.updatedAt?.slice(0, 10) || ''})`],
      [null, null, '← Stats Allowed per Game →', null, null, null, null, null, '← Rank (1 = Most Permissive) →'],
      ['Rank', 'Team', ...RANK_KEYS, ...RANK_KEYS.map((k) => `${k} Rank`)],
      ...ordered.map((t, i) => [i + 1, teamFull(t.abbr), ...t.v.map((x) => round(x, 3)), ...ranks.map((r) => r[t.abbr])]),
    ];
    return [tab, rows];
  });
  return { wb: book(sheets), teams: abbrs.length, name: 'NHL-Defense-Rankings.xlsx', updatedAt: file.updatedAt };
}
