// The NBA board rebuilt from ESPN's public box scores and graded with the site's own scorecard,
// slate by slate from the season's second night to --date, and one slate laid out game by game.
// The board is the site's (lib/nba/picks.js buildBoard on a PropFinder-shaped pull: every player's
// logs this season and last, the opponent's per-position table rebuilt the way PropFinder publishes
// it, the injury report ESPN attaches to each game), graded by lib/picks/scorecard.js the way the
// store's gradeSlate does. What ESPN cannot give: the book's lines (a pseudo line stands in — his
// last-ten average floored plus a half, the rung the board itself falls back to — so the chance is
// graded at a median line without a price), PropFinder's depth chart (the position is ESPN's), and
// last season's defense tables (a team without a game this season reads no matchup).
//
//   node --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --date 2026-10-27 \
//     --raw .nhl-data/audit/nba --out .nhl-data/audit/out
//
// --raw holds days/<YYYYMMDD>.json (ESPN scoreboards), games/<eventId>.json (summaries) and
// gamelogs/<espnId>.json (last season's game logs); --from the first slate graded (default: the
// season's second night, when a table exists).
import fs from 'node:fs';
import path from 'node:path';
import { parseSummary, parseScoreboard, derived } from '../../lib/nba/espn.js';
import { teamAbbrFromText } from '../../lib/nba/teams.js';
import { defenseAllowed } from '../../lib/nba/propfinder-nba.js';
import { nbaBoard, COCKTAIL, COCKTAIL_GROUP_OUT, COCKTAIL_SEASON_PULL, COCKTAIL_BEFORE_SCENARIO, COCKTAIL_BEFORE_STAR_OUT, COCKTAIL_BEFORE_OUTLIERS, COCKTAIL_BEFORE_RECIPE, RECIPE_COCKTAIL, LADDER_MARKETS, SHUFFLE_MARKETS } from '../../lib/nba/picks.js';
import { makeShuffle, pAt } from '../../lib/picks/shuffle.js';
import { gradeBoard, gradePredictors, summarize, asOf, etDate, PREDICTORS } from '../../lib/picks/scorecard.js';
import { normName } from '../../lib/nhl-data/names.js';
import { nbaBigGames, nbaOutliers, nbaBlowups } from '../../lib/nba/big.js';
import { OWN_WEIGHTS, ENV_WEIGHT, upperTail } from '../../lib/picks/projection.js';
import { calibrationOf, playChance, rungFit, calibrated, calibrate } from '../../lib/picks/calibration.js';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DATE = arg('--date'); const RAW = arg('--raw', '.nhl-data/audit/nba'); const OUT = arg('--out', '.nhl-data/audit/out'); const FROM = arg('--from', null);
// The pull's population: PropFinder's odds-only call lists the players the books price, about ten a team (77 for
// eight teams on 2026-10-27), plus the players out read one by one. --top is that count, by minutes over his last
// ten games before the slate; 0 keeps everyone who ever dressed (every bench player then weighs on the team scale).
const TOP = Number(arg('--top', '10'));
const PRIOR = arg('--prior', null);   // last season's box scores (prior/games), for the prior defense table
if (!DATE) { console.error('usage: --date YYYY-MM-DD [--raw dir] [--out dir] [--from YYYY-MM-DD]'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const SEASON = Number(arg('--season', '2026'));
// The board's cocktail: the site's (`site`, lib/nba/picks.js COCKTAIL), the board as it was before it (`old`), or a JSON object.
const CK_ARG = arg('--cocktail', 'site');
// `beforeStarOut` = the site's until 2026-11-09 (the teammates out on the last-five rule, no lineup outs); `before` = the site's until 2026-11-03 (the windows, the role pull, the without split); `recipe` = that with the per-stat
// recipe (the role pull kept); `site+{json}` / `before+{json}` = either with the JSON on top (one setting varied).
const PRESET = { site: COCKTAIL, groupOut: COCKTAIL_GROUP_OUT, beforeSeasonPull: COCKTAIL_SEASON_PULL, beforeScenario: COCKTAIL_BEFORE_SCENARIO, beforeStarOut: COCKTAIL_BEFORE_STAR_OUT, outliersOff: COCKTAIL_BEFORE_OUTLIERS, before: COCKTAIL_BEFORE_RECIPE, recipe: { ...COCKTAIL_BEFORE_RECIPE, ...RECIPE_COCKTAIL }, old: {} };
const plus = CK_ARG.match(/^(site|before)\+(.*)$/s);
const CK = PRESET[CK_ARG] || (plus ? { ...PRESET[plus[1]], ...JSON.parse(plus[2]) } : JSON.parse(CK_ARG));
// --features: every player-night's model features (lib/nba/model.js) with what he got, as -features.csv (the training file of
// tools/audit/nba_model_fit.py); --model <file>: the learned read's trees blended into the board (the cocktail's `model`).
const FEATURES = process.argv.includes('--features');
if (FEATURES) CK.modelFeatures = true;
if (arg('--model')) CK.model = JSON.parse(fs.readFileSync(arg('--model'), 'utf8'));
const featRows = []; let featCols = null;
const { buildBoard, ownWindows, statOf, actualFor } = nbaBoard(CK);
// The folders: this season's scoreboards and box scores, last season's game logs (defaults under --raw).
const DAYS = arg('--days', path.join(RAW, 'days')); const GAMES = arg('--games', path.join(RAW, 'games')); const LOGS = arg('--gamelogs', path.join(RAW, 'gamelogs'));
const TAG = arg('--tag', '');
// --marks: the site's chance at round marks for every player-night (the shuffle's read, the court's and the stat lists' figure), as -marks.csv
// --marks-all: every height the stat lists read (points and PRA by 5, the rest by 1), for the top-of-list study (nba_top10.py).
const STEPS = (lo, hi, by) => Array.from({ length: Math.floor((hi - lo) / by) + 1 }, (_, i) => lo + i * by);
const MARKS = process.argv.includes('--marks-all') ? { pts: STEPS(5, 60, 5), reb: STEPS(1, 20, 1), ast: STEPS(1, 16, 1), tpm: STEPS(1, 10, 1), pra: STEPS(10, 75, 5) } : process.argv.includes('--marks') ? { pts: [15, 20, 25, 30, 35, 40], reb: [6, 8, 10, 12, 15], ast: [4, 6, 8, 10, 12], tpm: [1, 2, 3, 4, 5, 6], pra: [25, 30, 35, 40, 45, 50], stl: [1, 2, 3], blk: [1, 2, 3] } : null;
const markRows = [];
const markShuffle = MARKS ? makeShuffle({ board: nbaBoard(CK), markets: SHUFFLE_MARKETS }) : null;
const DUMP = process.argv.includes('--board');   // also write the slate's board and its shuffle payloads as JSON (the page's data, for a look at the views)
const STATS = ['pts', 'reb', 'ast', 'tpm', 'pra'];
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
const r3 = (v) => (v == null ? null : Math.round(v * 1000) / 1000);
const r4 = (v) => (v == null ? null : Math.round(v * 10000) / 10000);
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const pct = (v) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
const f1 = (v) => (v == null ? '—' : Number(v).toFixed(1));
const f2 = (v) => (v == null ? '—' : Number(v).toFixed(2));
const f3 = (v) => (v == null ? "—" : Number(v).toFixed(3));
const readJson = (f) => JSON.parse(fs.readFileSync(f));

// ---- the raw feeds ----
const schedule = [];   // every game of the season with its ET slate date
for (const f of fs.readdirSync(DAYS).sort()) for (const g of parseScoreboard(readJson(path.join(DAYS, f))).games) if (!g.preseason) schedule.push({ ...g, slate: etDate(g.date) });
const results = {}; const reports = {};   // parsed box scores and ESPN's injury block per game
for (const f of fs.readdirSync(GAMES)) {
  const j = readJson(path.join(GAMES, f));
  const r = parseSummary(j);
  if (!r.final) continue;
  results[r.id] = r;
  reports[r.id] = (j.injuries || []).flatMap((t) => (t.injuries || []).map((x) => ({ team: teamAbbrFromText(t.team?.abbreviation), id: x.athlete?.id ? String(x.athlete.id) : null, name: x.athlete?.displayName || '', key: normName(x.athlete?.displayName), pos: x.athlete?.position?.abbreviation || null, status: x.status || null, detail: [x.details?.type, x.details?.detail].filter(Boolean).join(' ') || null, date: x.date || null })));
}
const slates = [...new Set(schedule.filter((g) => results[g.id]).map((g) => g.slate))].sort().filter((d) => d <= DATE);
const from = FROM || slates[1] || slates[0];

// ---- every player's logs: this season from the box scores, last season from his game log ----
const players = new Map();   // espnId → { id, key, name, team, pos, games: [] }
const playerOf = (p, team) => { let x = players.get(p.espnId); if (!x) { x = { id: p.espnId, key: normName(p.name), name: p.name, team, pos: p.pos, games: [] }; players.set(p.espnId, x); } return x; };
for (const g of schedule) {
  const r = results[g.id]; if (!r) continue;
  // His usage in the game (PropFinder's usagePct, read as a percent): his shots, free throws and turnovers over the
  // team's, while he was on the floor — 100 × (FGA + 0.44 FTA + TOV) × (team minutes / 5) / (min × the team's).
  const teamUse = {}; const teamMin = {};
  for (const p of r.players) if (p.played) { teamUse[p.team] = (teamUse[p.team] || 0) + (p.fga || 0) + 0.44 * (p.fta || 0) + (p.tov || 0); teamMin[p.team] = (teamMin[p.team] || 0) + (p.min || 0); }
  const usgOf = (p) => (p.min > 0 && teamUse[p.team] > 0 ? Math.round((1000 * ((p.fga || 0) + 0.44 * (p.fta || 0) + (p.tov || 0)) * (teamMin[p.team] / 5)) / (p.min * teamUse[p.team])) / 10 : null);
  for (const p of r.players) {
    if (!p.espnId) continue;
    const x = playerOf(p, p.team);
    if (g.slate >= (x.latest || '')) { x.team = p.team; x.pos = p.pos || x.pos; x.latest = g.slate; }
    if (!p.played) continue;
    x.games.push({ date: g.slate, day: g.slate, gameId: g.id, season: SEASON, type: 'REG', home: p.team === r.home, opp: p.team === r.home ? r.away : r.home, min: p.min, pts: p.pts, reb: p.reb, ast: p.ast, tpm: p.tpm, tpa: p.tpa, fgm: p.fgm, fga: p.fga, ftm: p.ftm, fta: p.fta, stl: p.stl, blk: p.blk, tov: p.tov, oreb: p.oreb, dreb: p.dreb, pf: p.pf, pra: p.pra, pr: p.pr, pa: p.pa, ra: p.ra, stlBlk: p.stlBlk, dd: p.dd, td3: p.td3, usg: usgOf(p), ...(p.starter ? { starter: 1 } : {}) });
  }
}
let withLast = 0;
const dash = (v, i) => { const x = Number(String(v ?? '').split('-')[i]); return Number.isFinite(x) ? x : 0; };
for (const x of players.values()) {
  const f = path.join(LOGS, `${x.id}.json`);
  if (!fs.existsSync(f)) continue;
  let gl; try { gl = readJson(f); } catch { continue; }
  const names = gl.names || []; const at = (stats, key) => stats[names.indexOf(key)];
  let any = false;
  for (const st of gl.seasonTypes || []) {
    // ESPN's log carries the season's preseason too; the pull drops it (seasonType PRE), so does the replay.
    const type = /post/i.test(st.displayName || '') ? 'PST' : /pre/i.test(st.displayName || '') ? 'PRE' : 'REG';
    if (type === 'PRE') continue;
    for (const c of st.categories || []) for (const e of c.events || []) {
      const ev = gl.events?.[e.eventId]; if (!ev || !e.stats) continue;
      const s = e.stats;
      const row = { date: etDate(ev.gameDate), day: etDate(ev.gameDate), gameId: String(e.eventId), season: SEASON - 1, type, home: ev.atVs !== '@', opp: teamAbbrFromText(ev.opponent?.abbreviation) || null, min: Number(at(s, 'minutes')) || 0, pts: Number(at(s, 'points')) || 0, reb: Number(at(s, 'totalRebounds')) || 0, ast: Number(at(s, 'assists')) || 0, tpm: dash(at(s, 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'), 0), tpa: dash(at(s, 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'), 1), fgm: dash(at(s, 'fieldGoalsMade-fieldGoalsAttempted'), 0), fga: dash(at(s, 'fieldGoalsMade-fieldGoalsAttempted'), 1), ftm: dash(at(s, 'freeThrowsMade-freeThrowsAttempted'), 0), fta: dash(at(s, 'freeThrowsMade-freeThrowsAttempted'), 1), stl: Number(at(s, 'steals')) || 0, blk: Number(at(s, 'blocks')) || 0, tov: Number(at(s, 'turnovers')) || 0, oreb: 0, dreb: 0, pf: Number(at(s, 'fouls')) || 0, starter: null };
      x.games.push(derived(row)); any = true;
    }
  }
  if (any) withLast++;
}
for (const x of players.values()) x.games.sort((a, b) => b.date.localeCompare(a.date));   // newest first, as the pull's logs

// ---- the opponent's table before a slate, in PropFinder's team-row shape, through the site's defenseAllowed ----
const POSW = { PG: { PG: 1 }, SG: { SG: 1 }, SF: { SF: 1 }, PF: { PF: 1 }, C: { C: 1 }, G: { PG: 0.5, SG: 0.5 }, F: { SF: 0.5, PF: 0.5 } };
const KEYS = { pts: 'points', reb: 'rebounds', ast: 'assists', tpm: 'threePointsMade', tpa: 'threePointsAtt', stl: 'steals', blk: 'blocks', tov: 'turnovers', ftm: 'freeThrowsMade' };
let priorRows = null;   // ABBR → the team's rows for last season (built once)
function priorTable() {
  if (priorRows || !PRIOR || !fs.existsSync(PRIOR)) return priorRows;
  const perTeam = {};
  for (const f of fs.readdirSync(PRIOR)) {
    let r; try { r = parseSummary(readJson(path.join(PRIOR, f))); } catch { continue; }
    if (!r.final) continue;
    for (const team of [r.away, r.home]) {
      const opp = team === r.away ? r.home : r.away;
      const against = { All: {} }; const own = {};
      for (const p of r.players) {
        if (!p.played) continue;
        for (const k of Object.keys(KEYS)) {
          if (p.team === team) own[k] = (own[k] || 0) + (p[k] || 0);
          if (p.team !== opp) continue;
          against.All[k] = (against.All[k] || 0) + (p[k] || 0);
          for (const [pos, w] of Object.entries(POSW[p.pos] || {})) { against[pos] ||= {}; against[pos][k] = (against[pos][k] || 0) + w * (p[k] || 0); }
        }
      }
      (perTeam[team] ||= []).push({ against, for: own });
    }
  }
  priorRows = {};
  for (const [abbr, games] of Object.entries(perTeam)) {
    const rows = [];
    const row = (pick, type, position) => { const r = { type, position, seasonYear: SEASON - 1, seasonType: 'REG', gamesPlayed: games.length, lastNGames: 0, lastUpdated: '2026-04-13' }; for (const [k, name] of Object.entries(KEYS)) r[name] = r2(mean(games.map((x) => pick(x)?.[k] || 0))); return r; };
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C', 'All']) rows.push(row((x) => x.against[pos], 'Opponent', pos));
    rows.push(row((x) => x.for, 'Team', 'All'));
    priorRows[abbr] = rows;
  }
  return priorRows;
}
function defenseBefore(slate) {
  const prior = priorTable();
  const perTeam = {};   // ABBR → [{ against: { PG: {pts…}, … , All }, for: {…} }] one entry a game, oldest first
  for (const g of schedule.filter((x) => x.slate < slate && results[x.id]).sort((a, b) => a.slate.localeCompare(b.slate))) {
    const r = results[g.id];
    for (const team of [r.away, r.home]) {
      const opp = team === r.away ? r.home : r.away;
      const against = { All: {} }; const own = {};
      for (const p of r.players) {
        if (!p.played) continue;
        const target = p.team === opp ? against : null;
        for (const [k] of Object.entries(KEYS)) {
          if (p.team === team) own[k] = (own[k] || 0) + (p[k] || 0);
          if (!target) continue;
          target.All[k] = (target.All[k] || 0) + (p[k] || 0);
          for (const [pos, w] of Object.entries(POSW[p.pos] || {})) { target[pos] ||= {}; target[pos][k] = (target[pos][k] || 0) + w * (p[k] || 0); }
        }
      }
      (perTeam[team] ||= []).push({ against, for: own });
    }
  }
  const teams = [];
  for (const abbr of new Set([...Object.keys(perTeam), ...Object.keys(prior || {})])) {
    const games = perTeam[abbr] || [];
    const stats = [...(prior?.[abbr] || [])];
    if (!games.length) { teams.push({ code: abbr, stats }); continue; }
    const row = (list, pick, type, position, lastN = null) => {
      const r = { type, position, seasonYear: SEASON, seasonType: 'REG', gamesPlayed: list.length, lastNGames: lastN || 0, lastUpdated: slate };
      for (const [k, name] of Object.entries(KEYS)) r[name] = r2(mean(list.map((x) => pick(x)?.[k] || 0)));
      return r;
    };
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C', 'All']) stats.push(row(games, (x) => x.against[pos], 'Opponent', pos));
    stats.push(row(games, (x) => x.for, 'Team', 'All'));
    for (const n of [5, 10]) if (games.length >= n) { const last = games.slice(-n); for (const pos of ['PG', 'SG', 'SF', 'PF', 'C', 'All']) stats.push(row(last, (x) => x.against[pos], 'Opponent', pos, n)); stats.push(row(last, (x) => x.for, 'Team', 'All', n)); }
    teams.push({ code: abbr, stats });
  }
  return defenseAllowed(teams, { season: SEASON });
}

// ---- the pull for a slate: the teams' players with their logs, pseudo lines, the table, the report ----
function pullFor(slate) {
  const games = schedule.filter((g) => g.slate === slate);
  const teams = new Set(games.flatMap((g) => [g.away, g.home]));
  const rows = games.flatMap((g) => reports[g.id] || []).filter((r) => teams.has(r.team));
  const list = [];
  for (const x of players.values()) {
    if (!teams.has(x.team)) continue;
    const before = x.games.filter((g) => g.date < slate);
    const props = [];
    if (before.length) for (const market of LADDER_MARKETS) {
      const vals = before.slice(0, 10).map((g) => statOf(g, market)).filter((v) => v != null);
      if (!vals.length || !vals.some((v) => v > 0)) continue;
      props.push({ market, line: Math.floor(mean(vals)) + 0.5, odds: null, underOdds: null, book: null, books: 0, isMain: true, lines: [] });
    }
    const rep = rows.find((r) => (r.id && r.id === x.id) || (r.team === x.team && r.key === x.key)) || null;
    list.push({ id: x.id, key: x.key, name: x.name, team: x.team, pos: { G: 'SG', F: 'SF' }[x.pos] || x.pos, espnPos: x.pos, status: 'ACT', injury: rep?.status || null, injuryDetail: rep?.detail || null, injuryFrom: rep ? 'report' : null, games: x.games, props });
  }
  let kept = list;
  if (TOP > 0) {
    kept = [];
    for (const team of teams) {
      const mine = list.filter((p) => p.team === team);
      const minutes = (p) => { const before = p.games.filter((g) => g.date < slate).slice(0, 10); return before.length ? mean(before.map((g) => g.min)) : -1; };
      const out = mine.filter((p) => p.injury && /^(out|doubtful)/i.test(p.injury) && p.games.some((g) => g.date < slate));
      const priced = mine.filter((p) => !out.includes(p) && p.games.some((g) => g.date < slate)).sort((a, b) => minutes(b) - minutes(a)).slice(0, TOP);
      kept.push(...priced, ...out);
    }
  }
  return { at: `${slate}T12:00:00Z`, season: SEASON, source: 'espn-audit', data: { players: kept, defense: defenseBefore(slate), depth: null, injuries: { source: 'espn-summary', rows, count: rows.length } } };
}

const actualOf = (g, p, market) => { const line = actualFor(results[g.id], p); return line === undefined ? undefined : line && line.played !== false ? statOf(line, market) : null; };

// ---- every slate graded the way the store grades it ----
const graded = []; const boards = {}; const extra = []; const rungs = []; const bigRows = [];   // bigRows: the site's big-game read (lib/nba/big.js), graded   // extra: per player-market rows with the projection's parts
for (const slate of slates.filter((d) => d >= from)) {
  const games = schedule.filter((g) => g.slate === slate).map(({ slate: _s, ...g }) => g);
  const pf = pullFor(slate);
  const cut = asOf(pf, games);
  // Tonight's starting fives: the box score's starters, standing in for RotoWire's confirmed lineup (the cocktail's `lineup`).
  const lineups = { teams: {} };
  for (const g of games) { const r = results[g.id]; if (!r) continue; for (const p of r.players) if (p.starter && p.played) { const t = (lineups.teams[p.team] ||= { status: 'confirmed', starters: [] }); t.starters.push({ name: p.name }); } }
  const board = buildBoard({ season: SEASON, date: slate, games, sheets: [], pf: cut, results, lineups });
  const logsOf = new Map(cut.data.players.map((x) => [x.key, x.games || []]));
  boards[slate] = board;
  if (MARKS) for (const [market, marks] of Object.entries(MARKS)) {
    const sh = markShuffle.shuffleOf({ market, board, pf: cut, season: SEASON, results });
    for (const pl of sh?.players || []) {
      if (pl.actual == null) continue;
      for (const h of marks) { const i = sh.heights.indexOf(h); const p = i < 0 ? null : pAt(pl, sh.heights, i); if (p != null) markRows.push([slate, pl.espnId || '', JSON.stringify(pl.key), pl.team, market, h, p, pl.exp, pl.actual].join(',')); }
    }
  }
  if (DUMP && slate === DATE) {
    const sh = makeShuffle({ board: nbaBoard(CK), markets: SHUFFLE_MARKETS });
    const shuffle = Object.fromEntries(SHUFFLE_MARKETS.map(({ market }) => [market, sh.shuffleOf({ market, board, pf: cut, season: SEASON, results })]));
    fs.mkdirSync(OUT, { recursive: true });
    // The Big games tab's lists, as the site's binding (lib/nba/picks.js buildBoard) puts them on the board.
    const bigCtx = { pf: cut, results, statOf, actualFor, season: SEASON };
    const big = { ...nbaBigGames(board, bigCtx), outliers: nbaOutliers(board, bigCtx), blowups: nbaBlowups(board, bigCtx) };
    fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-board.json`), JSON.stringify({ board: { ...board, date: slate, big }, shuffle }));
  }
  if (process.argv.includes('--big')) {
    const big = nbaBigGames(board, { pf: cut, results, statOf, actualFor });
    for (const r of Object.values(big.rows)) {
      const bg = board.games.find((x) => x.id === r.game); const act = actualOf(bg, { key: r.key, player: r.player, team: r.team }, r.market);
      if (act == null) continue;
      for (const mk of r.marks) bigRows.push({ slate, market: r.market, mark: mk, p: r.p[mk], hit: act >= mk ? 1 : 0 });
    }
  }
  const g = gradeBoard(board, { key: slate, label: slate, actualOf });
  g.pred = gradePredictors(board, cut, { key: slate, season: SEASON, actualOf, ownWindows });
  graded.push(g);
  if (FEATURES) for (const bg of board.games) for (const side of Object.values(bg.sides || {})) for (const p of side.players || []) {
    if (!p.modelFeats || p.out) continue;
    const line = results[bg.id]?.players.find((x) => normName(x.name) === p.key && x.team === side.team) || null;
    if (!line || !line.played) continue;
    featCols ||= Object.keys(p.modelFeats);
    featRows.push([slate, p.espnId || line.espnId || '', JSON.stringify(p.key), side.team, line.pts ?? '', line.reb ?? '', line.ast ?? '', line.tpm ?? '', line.min ?? '', ...featCols.map((c) => p.modelFeats[c] ?? '')].join(','));
  }
  for (const bg of board.games) for (const side of Object.values(bg.sides || {})) for (const p of side.players || []) for (const [market, r] of Object.entries(p.ranges || {})) {
    const actual = actualOf(bg, p, market); if (actual == null) continue;
    const line = results[bg.id]?.players.find((x) => normName(x.name) === p.key && x.team === side.team) || null;
    const stat = market === 'pra' ? 'pra' : market;
    const pr = side.allowed?.prior?.rows?.[p.envPos]?.[stat]; const prL = side.allowed?.prior?.league?.[p.envPos]?.[stat];
    const matchupPrior = pr?.value != null && prL > 0 ? r3(1 + ENV_WEIGHT * (pr.value / prL - 1)) : null;
    const gp = side.allowed?.rows?.[p.envPos]?.gp ?? null;
    const rk = side.allowed?.rows?.[p.envPos]?.[stat]?.rank ?? null; const cnt = side.allowed?.count || 30;
    for (const rung of p.ladders?.[market] || []) rungs.push({ slate, market, line: rung.line, model: rung.model, emp: rung.emp, wModel: rung.wModel ?? 0.5, p: rung.p, proj: rung.proj, base: rung.base ?? rung.proj, up: rung.reach?.up ?? null, down: rung.reach?.down ?? null, where: rk != null && gp != null ? Math.max(-1, Math.min(1, 1 - (2 * (rk - 1)) / (cnt - 1))) : null, gp, sd: rung.sd, n: rung.rates?.n ?? 0, main: !!rung.main, hit: actual > rung.line ? 1 : 0 });
    extra.push({ slate, game: bg.id, team: side.team, opp: side.opp, venue: side.venue || null, espnId: p.espnId || line?.espnId || null, key: p.key, player: p.player, pos: p.pos, envPos: p.envPos, market, matchupPrior, gp, exp: r.exp, rate: r.rate, matchup: r.matchup, teamScale: r.team, env: r.env, floor: r.floor, ceiling: r.ceiling, sd: p.ladders?.[market]?.[0]?.sd ?? null, lift: r.lift || 0, liftFrom: r.liftFrom || null, minFactor: r.minutes || null, minutes: p.minutes || null, out: !!p.out, actual, actualMin: line?.min ?? null, withoutN: p.without?.n || 0, withoutW: p.without?.weight || 0,
      // for the per-stat read (docs/audits/2026-10-29-nba-projections.md): his games this season, his own windows, the minutes read, the matchup undamped
      nThis: (logsOf.get(p.key) || []).filter((x) => x.season === SEASON && (x.type === 'REG' || !x.type)).length, ownSeason: p.own?.[stat]?.season ?? null, ownL10: p.own?.[stat]?.l10 ?? null, ownL5: p.own?.[stat]?.l5 ?? null,
      minTonight: p.minutes?.tonight ?? null, minBefore: p.minutes?.scenario?.before ?? null, ...Object.fromEntries(['back', 'short', 'deep', 'out', 'returns', 'b2b', 'favourite', 'underdog'].map((k) => [`scen_${k}`, (p.minutes?.scenario?.parts || []).find((x) => x[0] === k)?.[1] ?? (p.minutes?.scenario ? 0 : '')])), minBase: p.minutes?.base ?? null, rawMatchup: r.matchupFrom?.raw ?? r.matchup ?? null, matchupWeight: r.matchupFrom?.weight ?? null,
      // for the ceiling read (the cocktail's reach): the stated centre before it, his upside / downside ratios, the opponent's rank at his spot
      base: r.base ?? r.exp, lineup: r.lineup ?? null, role: p.lineup?.role ?? null, startShare: p.lineup?.share ?? null, up: r.reach?.up ?? null, down: r.reach?.down ?? null, rank: side.allowed?.rows?.[p.envPos]?.[stat]?.rank ?? null, count: side.allowed?.count || 30, reachAdd: r.reach?.add || 0,
      // for the stars' read (docs/audits/2026-11-13-nba-stars.md): the teammates-out factor and who, the opponent in all positions, the side's players out
      seasonPull: r.seasonPull?.f ?? null, groupOut: r.groupOut ?? null, grp: r.groupOutFrom?.group ?? null, outM: r.out ?? null, outFrom: (r.outFrom || []).join('; ') || null, teamRank: side.against?.stats?.[stat]?.rank ?? null, teamVal: side.against?.stats?.[stat]?.value ?? null, teamLg: side.against?.stats?.[stat]?.league ?? null, sideOut: (side.out || []).length, starter: p.lineup?.role ?? (p.depth === 1 ? 'depth1' : null) });
  }
}
const sum = summarize(graded, {});
const md = []; const line = (s = '') => md.push(s);
const table = (head, rows) => { line(`| ${head.join(' | ')} |`); line(`| ${head.map(() => '---').join(' | ')} |`); for (const r of rows) line(`| ${r.join(' | ')} |`); line(); };
const sc = (s) => (s?.n ? [s.n, pct(s.said), pct(s.hit), pct(s.diff), s.brier] : [0, '—', '—', '—', '—']);

line(`# NBA board rebuilt from the box scores: ${from} → ${DATE}`);
line();
line(`${Object.keys(results).length} box scores this season, ${players.size} players with logs (${withLast} with last season's game log), ${graded.length} slates graded from ${from}: ${sum.plays} chance reads at the pseudo line (his last-ten average floored + ½, no price), ${graded.reduce((s, g) => s + g.rungs.length, 0)} ladder rungs, ${graded.reduce((s, g) => s + (g.pred || []).length, 0)} projections against a figure.`);
line();
line('## The chance read, season to date (at the pseudo line; the price is not in it)');
line();
table(['Rows', 'n', 'said', 'hit', 'hit − said', 'Brier'], [['Every play', ...sc(sum.all)], ['On the board (the tables)', ...sc(sum.board)]]);
line('### By chance bucket');
line();
table(['Bucket', 'n', 'said', 'hit', 'hit − said', 'Brier', 'on the board n', 'said', 'hit'], sum.buckets.map((b) => [b.label, ...sc(b.all), b.board.n, pct(b.board.said), pct(b.board.hit)]));
line('### By market');
line();
table(['Market', 'n', 'said', 'hit', 'hit − said', 'Brier'], sum.markets.map((m) => [m.label, ...sc(m.all)]));
line('### By the opponent’s third at his position, and by form');
line();
table(['Cut', 'n', 'said', 'hit', 'hit − said', 'Brier'], [...sum.thirds, ...sum.forms].map((t) => [t.label, ...sc(t.all)]));

line('## The ladders: the model half (his distribution) against the hit-rate half and the blend');
line();
table(['Market', 'rungs', 'model said', 'model hit', 'model Brier', 'hit-rate said', 'hit-rate Brier', 'blend said', 'blend Brier', 'main rung said / hit / Brier', 'ceiling rungs (20–35%) said / hit'], sum.ladders.map((l) => [l.label, l.common, pct(l.model.said), pct(l.model.hit), l.model.brier, pct(l.emp.said), l.emp.brier, pct(l.blend.said), l.blend.brier, `${pct(l.main.said)} / ${pct(l.main.hit)} / ${l.main.brier}`, `${pct(l.ceiling.said)} / ${pct(l.ceiling.hit)} (${l.ceiling.n})`]));
line('### Rung calibration by bucket (the blend the board shows)');
line();
for (const l of sum.ladders) { line(`**${l.label}**`); line(); table(['Bucket', 'n', 'said', 'hit', 'hit − said'], l.buckets.filter((b) => b.n).map((b) => [b.label, b.n, pct(b.said), pct(b.hit), pct(b.diff)])); }

line('## The predictors: his windows, the board’s blend, the projection, each against his figure');
line();
for (const p of sum.predictors) {
  line(`### ${p.label}`);
  line();
  table(['Read', 'n', 'avg said', 'avg actual', 'bias', 'MAE', 'RMSE', 'over the pseudo line: said', 'hit', 'Brier'], (p.predictors || p.each || []).filter((x) => x.n).map((x) => [x.label, x.n, f1(x.avg), f1(x.actual), f2(x.bias), f2(x.mae), f2(x.rmse), pct(x.said), pct(x.hit), x.brier ?? '—']));
}

// ---- the experiments on the projection's parts ----
line('## Experiments on the projection (season to date, every player-market with a figure)');
line();
const pred = graded.flatMap((g) => g.pred || []);
const mae = (rows, f) => { const e = rows.map((r) => f(r)).filter((v) => v != null).map((v, i) => v); return e.length ? r2(mean(e.map(Math.abs))) : null; };
const bias = (rows, f) => { const e = rows.map((r) => f(r)).filter((v) => v != null); return e.length ? r2(mean(e)) : null; };
line('### The blend of his season with his last ten (OWN_WEIGHTS: last ten 0.35, season 0.65)');
line();
const both = pred.filter((r) => r.own10 != null && r.ownSeason != null);
table(['Last-ten weight', 'n', 'MAE', 'bias'], [0, 0.2, 0.35, 0.5, 0.65, 0.8, 1].map((w) => [w, both.length, mae(both, (r) => w * r.own10 + (1 - w) * r.ownSeason - r.actual), bias(both, (r) => w * r.own10 + (1 - w) * r.ownSeason - r.actual)]));
const w20 = pred.filter((r) => r.own20 != null && r.ownSeason != null && r.own10 != null);
table(['Window as the rate', 'n', 'MAE', 'bias'], [['Last 3', 'own3'], ['Last 5', 'own5'], ['Last 10', 'own10'], ['Last 20', 'own20'], ['Season to date', 'ownSeason'], ['The board’s blend', 'blend'], ['Projection (blend × matchup × team)', 'proj']].map(([label, k]) => [label, w20.filter((r) => r[k] != null).length, mae(w20, (r) => (r[k] == null ? null : r[k] - r.actual)), bias(w20, (r) => (r[k] == null ? null : r[k] - r.actual))]));
line('### The matchup’s weight (ENV_WEIGHT = 0.6 on the opponent’s deviation from the league at his spot)');
line();
const withEnv = extra.filter((r) => r.matchup != null && r.rate != null);
const atWeight = (r, e) => r.rate * (1 + (e / ENV_WEIGHT) * (r.matchup - 1)) * (r.teamScale ?? 1);
table(['Weight', 'n', 'MAE', 'bias'], [0, 0.3, 0.6, 1.0, 1.5].map((e) => [e, withEnv.length, mae(withEnv, (r) => atWeight(r, e) - r.actual), bias(withEnv, (r) => atWeight(r, e) - r.actual)]));
line('### This season’s table shrunk toward the league at games / (games + K) (the rows with a matchup and the team’s games)');
line();
{
  const rows = extra.filter((r) => r.matchup != null && r.rate != null && r.gp != null);
  const at = (r, K) => { const w = K === 0 ? 1 : r.gp / (r.gp + K); return r.rate * (1 + w * (r.matchup - 1)) * (r.teamScale ?? 1); };
  table(['K', 'n', 'MAE', 'bias'], [0, 3, 5, 10, 20, 40].map((K) => [K === 0 ? '0 (the board)' : K, rows.length, mae(rows, (r) => at(r, K) - r.actual), bias(rows, (r) => at(r, K) - r.actual)]));
}
line('### The ceiling read: the centre toward his ceiling in a soft matchup (the cocktail’s reach; Vincent, 2026-10-31)');
line();
{
  // The rows with a table at his spot and his upside on record: the stated centre (before the reach), the opponent's rank placed in
  // the league (1 = the softest), his top and bottom quarters as ratios on his mean.
  const rows = extra.filter((r) => r.base > 0 && r.rank != null && r.gp != null && r.up != null && r.down != null && r.actual != null);
  const whereOf = (r) => Math.max(-1, Math.min(1, 1 - (2 * (r.rank - 1)) / (r.count - 1)));
  const at = (r, reach, K, down = 0) => { const w = K === 0 ? 1 : r.gp / (r.gp + K); const where = whereOf(r) * w; const add = where > 0 ? reach * where * (r.up - 1) * r.base : -down * -where * (1 - r.down) * r.base; return r.base + add; };
  line(`${rows.length} projections with a table at his spot and his spread on record. First the question itself: does a player beat his stated centre in a soft matchup, and more so when his nights run high (his upside, the top quarter of his nights over his mean)?`);
  line();
  const third = (w) => (w > 1 / 3 ? 'soft' : w < -1 / 3 ? 'tough' : 'middle');
  const upTier = (u) => (u >= 1.5 ? 'big upside (q75 ≥ 1.5× his mean)' : u >= 1.25 ? 'some upside (1.25–1.5×)' : 'steady (under 1.25×)');
  const cells = [];
  for (const t of ['soft', 'middle', 'tough']) for (const u of ['big upside (q75 ≥ 1.5× his mean)', 'some upside (1.25–1.5×)', 'steady (under 1.25×)']) {
    const list = rows.filter((r) => third(whereOf(r)) === t && upTier(r.up) === u);
    if (!list.length) continue;
    cells.push([t, u, list.length, f2(mean(list.map((r) => r.actual - r.base))), pct(mean(list.map((r) => (r.actual - r.base) / r.base))), f2(mean(list.map((r) => Math.abs(r.actual - r.base)))), pct(mean(list.map((r) => (r.actual > r.base * r.up ? 1 : 0))))]);
  }
  table(['Matchup third (PropFinder’s rank at his spot)', 'His upside', 'n', 'actual − centre', 'as a share of the centre', 'MAE', 'nights over his ceiling (centre × q75 ratio)'], cells);
  line('By stat, the soft third against the rest (actual − centre as a share of the centre):');
  line();
  table(['Stat', 'soft n', 'soft: actual − centre', 'share', 'middle share', 'tough n', 'tough share'], STATS.map((m) => { const mine = rows.filter((r) => r.market === m); const s = mine.filter((r) => third(whereOf(r)) === 'soft'); const mid = mine.filter((r) => third(whereOf(r)) === 'middle'); const t = mine.filter((r) => third(whereOf(r)) === 'tough'); const sh = (l) => (l.length ? pct(mean(l.map((r) => (r.actual - r.base) / r.base))) : '—'); return [m, s.length, s.length ? f2(mean(s.map((r) => r.actual - r.base))) : '—', sh(s), sh(mid), t.length, sh(t)]; }));
  line('The reach, measured: the centre + reach × where × (his upside − 1) × the centre in a soft spot (where 1 at rank 1, 0 at the league’s middle), PropFinder’s rank counted at gp / (gp + K); `down` the same toward his floor in a tough spot. MAE over every stat in its own units, then per stat.');
  line();
  const grid = [];
  for (const K of [0, 10, 40]) for (const down of [0, 'same']) for (const reach of [0, 0.1, 0.2, 0.3, 0.5, 0.75, 1]) {
    if (reach === 0 && (K !== 0 || down !== 0)) continue;
    const d = down === 'same' ? reach : 0;
    const err = rows.map((r) => at(r, reach, K, d) - r.actual);
    const per = STATS.map((m) => { const mine = rows.filter((r) => r.market === m); return mine.length ? f2(mean(mine.map((r) => Math.abs(at(r, reach, K, d) - r.actual)))) : '—'; });
    const soft = rows.filter((r) => whereOf(r) > 1 / 3); const softErr = soft.map((r) => at(r, reach, K, d) - r.actual);
    grid.push([reach === 0 ? '0 (the board)' : reach, reach === 0 ? '—' : K, reach === 0 ? '—' : down, rows.length, f3(mean(err.map(Math.abs))), f3(mean(err)), ...per, soft.length, f3(mean(softErr.map(Math.abs))), f3(mean(softErr))]);
  }
  table(['reach', 'K', 'down', 'n', 'MAE (all)', 'bias', ...STATS.map((m) => `MAE ${m}`), 'soft-third n', 'soft MAE', 'soft bias'], grid);
  // The same at the rungs: the model half recentred on the moved centre, every rung of the rows above (the main rung apart).
  const rungRows = rungs.filter((r) => r.sd > 0 && r.proj != null && r.base != null && r.up != null && r.where != null);
  if (rungRows.length) {
    line('At the rungs (the model half recentred, the cleared-it half as it was): the Brier of every rung and of the main rung, the 60–80% bands.');
    line();
    const brier = (list, f) => r4(mean(list.map((r) => (f(r) - r.hit) ** 2)));
    const band = (list, f, lo, hi) => { const l = list.filter((r) => f(r) >= lo && f(r) < hi); return l.length ? `${l.length} · ${pct(mean(l.map(f)))} → ${pct(mean(l.map((r) => r.hit)))}` : '—'; };
    const reads = [[0, 0, 0], [0.2, 0, 0], [0.3, 0, 0], [0.5, 0, 0], [0.3, 10, 0], [0.3, 40, 0], [0.3, 0, 0.3], [0.5, 0, 0.5]];
    table(['reach', 'K', 'down', 'rungs', 'blend Brier', 'main rung Brier', 'main: 60–70% n · said → hit', '70–80%', '80%+', 'soft-third main Brier'], reads.map(([reach, K, down]) => {
      const centre = (r) => { const w = K === 0 ? 1 : r.gp / (r.gp + K); const where = r.where * w; const add = where > 0 ? reach * where * (r.up - 1) * r.base : -down * -where * (1 - r.down) * r.base; return r.base + add; };
      const f = (r) => { const m = upperTail((r.line - centre(r)) / r.sd); return r.emp == null ? m : r.wModel * m + (1 - r.wModel) * r.emp; };
      const main = rungRows.filter((r) => r.main); const soft = main.filter((r) => r.where > 1 / 3);
      return [reach, K, down, rungRows.length, brier(rungRows, f), brier(main, f), band(main, f, 0.6, 0.7), band(main, f, 0.7, 0.8), band(main, f, 0.8, 1.01), soft.length ? brier(soft, f) : '—'];
    }));
  }
}
line('### His spread widened: the model half at sd × k (every rung)');
line();
{
  const rows = rungs.filter((r) => r.sd > 0 && r.proj != null);
  const brier = (f) => r4(mean(rows.map((r) => (f(r) - r.hit) ** 2)));
  const band = (f, lo, hi) => { const list = rows.filter((r) => f(r) >= lo && f(r) < hi); return list.length ? `${list.length} · ${pct(mean(list.map(f)))} → ${pct(mean(list.map((r) => r.hit)))}` : '—'; };
  table(['k', 'rungs', 'model Brier', 'blend Brier', 'blend 60–70%: n · said → hit', '70–80%', '80%+', 'blend under 20%'], [1, 1.2, 1.4, 1.6].map((k) => { const m = (r) => upperTail((r.line - r.proj) / (r.sd * k)); const b = (r) => (r.emp == null ? m(r) : 0.5 * m(r) + 0.5 * r.emp); return [k, rows.length, brier(m), brier(b), band(b, 0.6, 0.7), band(b, 0.7, 0.8), band(b, 0.8, 1.01), band(b, 0, 0.2)]; }));
}
line('### A straight recalibration of the blend (logit slope and intercept fitted on the slates before the last two, scored on the last two)');
line();
{
  const logit = (p) => Math.log(Math.max(p, 1e-4) / Math.max(1 - p, 1e-4)); const sig = (x) => 1 / (1 + Math.exp(-x));
  const cutAt = slates[slates.length - 2];
  const fit = rungs.filter((r) => r.slate < cutAt); const test = rungs.filter((r) => r.slate >= cutAt);
  let a = 0; let b = 1;
  for (let it = 0; it < 400; it++) { let ga = 0; let gb = 0; for (const r of fit) { const x = logit(r.p); const q = sig(a + b * x); ga += q - r.hit; gb += (q - r.hit) * x; } a -= 0.5 * ga / fit.length; b -= 0.5 * gb / fit.length; }
  const brier = (rows, f) => r4(mean(rows.map((r) => (f(r) - r.hit) ** 2)));
  const band = (rows, f, lo, hi) => { const list = rows.filter((r) => f(r) >= lo && f(r) < hi); return list.length ? `${list.length} · ${pct(mean(list.map(f)))} → ${pct(mean(list.map((r) => r.hit)))}` : '—'; };
  line(`Fitted on ${fit.length} rungs: slope ${f2(b)}, intercept ${f2(a)} (a slope under 1 pulls every chance toward 50%).`);
  line();
  table(['Chance on the last two slates', 'rungs', 'Brier', '60–70%: n · said → hit', '70–80%', '80%+'], [['As shipped', (r) => r.p], ['Recalibrated', (r) => sig(a + b * logit(r.p))]].map(([label, f]) => [label, test.length, brier(test, f), band(test, f, 0.6, 0.7), band(test, f, 0.7, 0.8), band(test, f, 0.8, 1.01)]));
}
if (extra.some((r) => r.matchupPrior != null)) {
  line('### The matchup from last season’s full table in place of this season’s (the rows with both)');
  line();
  const both = extra.filter((r) => r.matchupPrior != null && r.matchup != null && r.rate != null);
  table(['Read', 'n', 'MAE', 'bias'], [['His rate alone (× team)', (r) => r.rate * (r.teamScale ?? 1)], ['× this season’s table (the board)', (r) => r.rate * r.matchup * (r.teamScale ?? 1)], ['× last season’s table', (r) => r.rate * r.matchupPrior * (r.teamScale ?? 1)], ['× the two tables’ mean', (r) => r.rate * ((r.matchup + r.matchupPrior) / 2) * (r.teamScale ?? 1)]].map(([label, f]) => [label, both.length, mae(both, (r) => f(r) - r.actual), bias(both, (r) => f(r) - r.actual)]));
}
line('### The ladder’s chance recalibrated: the hit-rate half shrunk, or weighed less (every rung with a figure)');
line();
{
  const K = 6;
  const variants = [
    ['As shipped: ½ model + ½ hit rate', (r) => r.p],
    ['Model half alone', (r) => r.model],
    ['Hit rate alone', (r) => r.emp ?? r.model],
    ['Hit rate shrunk to ½ at n / (n + 6), then ½ + ½', (r) => (r.emp == null ? r.model : 0.5 * r.model + 0.5 * ((r.n * r.emp + K * 0.5) / (r.n + K)))],
    ['Hit rate shrunk to the model at n / (n + 6), then ½ + ½', (r) => (r.emp == null ? r.model : 0.5 * r.model + 0.5 * ((r.n * r.emp + K * r.model) / (r.n + K)))],
    ['0.6 model + 0.4 hit rate', (r) => (r.emp == null ? r.model : 0.6 * r.model + 0.4 * r.emp)],
    ['0.7 model + 0.3 hit rate', (r) => (r.emp == null ? r.model : 0.7 * r.model + 0.3 * r.emp)],
  ];
  const brier = (rows, f) => r4(mean(rows.map((r) => (f(r) - r.hit) ** 2)));
  const band = (rows, f, lo, hi) => { const list = rows.filter((r) => f(r) >= lo && f(r) < hi); return list.length ? `${list.length} · ${pct(mean(list.map(f)))} → ${pct(mean(list.map((r) => r.hit)))}` : '—'; };
  table(['Chance', 'rungs', 'Brier', 'main rung Brier', '50–60%: n · said → hit', '60–70%', '70–80%', '80%+'], variants.map(([label, f]) => [label, rungs.length, brier(rungs, f), brier(rungs.filter((r) => r.main), f), band(rungs, f, 0.5, 0.6), band(rungs, f, 0.6, 0.7), band(rungs, f, 0.7, 0.8), band(rungs, f, 0.8, 1.01)]));
}
line('### By slate: the chance read and the projection');
line();
table(['Slate', 'plays', 'said', 'hit', 'on the board', 'said', 'hit', 'projections', 'bias (pts)', 'MAE (pts)'], sum.bySlate.map((b) => { const rows = pred.filter((r) => r.slate === b.key && r.market === 'pts'); return [b.key, b.plays, pct(b.all.said), pct(b.all.hit), b.board.n, pct(b.board.said), pct(b.board.hit), rows.length, bias(rows, (r) => r.proj - r.actual), mae(rows, (r) => r.proj - r.actual)]; }));
line('### His spread: where his figure landed against the floor–ceiling (the quartiles: half the nights between them by construction)');
line();
const withSd = extra.filter((r) => r.sd > 0);
const z = (r) => (r.actual - r.exp) / r.sd;
table(['Market', 'n', 'within floor–ceiling', 'under the floor', 'over the ceiling', 'beyond ±1 sd', 'beyond ±2 sd', 'mean z', 'sd of z'], STATS.map((m) => { const rows = withSd.filter((r) => r.market === m); const zs = rows.map(z); const sdz = zs.length > 1 ? Math.sqrt(mean(zs.map((v) => (v - mean(zs)) ** 2))) : null; return [m, rows.length, pct(mean(zs.map((v) => (Math.abs(v) <= 0.6745 ? 1 : 0)))), pct(mean(zs.map((v) => (v < -0.6745 ? 1 : 0)))), pct(mean(zs.map((v) => (v > 0.6745 ? 1 : 0)))), pct(mean(zs.map((v) => (Math.abs(v) > 1 ? 1 : 0)))), pct(mean(zs.map((v) => (Math.abs(v) > 2 ? 1 : 0)))), f2(mean(zs)), f2(sdz)]; }));
line('### The reads that moved a figure: the vacated lifts, the minutes factor, the without split, the team scale');
line();
const lifted = extra.filter((r) => r.lift > 0); const minned = extra.filter((r) => r.minFactor && r.minFactor !== 1); const wo = extra.filter((r) => r.withoutN > 0); const scaled = extra.filter((r) => r.teamScale != null && r.teamScale < 1);
table(['Rows', 'n', 'bias with the read', 'bias without it', 'MAE with', 'MAE without'], [
  ['With a vacated lift', lifted, (r) => r.exp - r.actual, (r) => r.exp - r.lift * (r.env ?? 1) - r.actual],
  ['With a minutes factor', minned, (r) => r.exp - r.actual, (r) => r.exp / r.minFactor - r.actual],
  ['With a team scale under 1', scaled, (r) => r.exp - r.actual, (r) => r.exp / r.teamScale - r.actual],
].map(([label, rows, a, b]) => [label, rows.length, bias(rows, a), bias(rows, b), mae(rows, a), mae(rows, b)]));
if (wo.length) { const s = wo.filter((r) => r.market === 'pts'); line(`${wo.length} player-markets carried a without-teammate split (${s.length} on points: bias ${bias(s, (r) => r.exp - r.actual)}, MAE ${mae(s, (r) => r.exp - r.actual)}).`); line(); }
line('### The minutes factor by its size (points rows): the minutes it read against the minutes he played');
line();
{
  const rows = extra.filter((r) => r.market === 'pts' && r.minutes && r.actualMin != null);
  const cuts = [['under 0.9', 0, 0.9], ['0.9–1.1', 0.9, 1.1], ['1.1–1.2', 1.1, 1.2], ['1.2–1.3', 1.2, 1.3], ['1.3 (the cap)', 1.3, 9]];
  table(['Factor', 'n', 'minutes read', 'minutes behind the rate', 'minutes played', 'did not play', 'bias (pts)', 'MAE', 'bias without the factor'], cuts.map(([label, lo, hi]) => { const list = rows.filter((r) => r.minutes.factor >= lo && r.minutes.factor < hi); return [label, list.length, f1(mean(list.map((r) => r.minutes.tonight))), f1(mean(list.map((r) => r.minutes.base))), f1(mean(list.map((r) => r.actualMin))), list.filter((r) => r.actualMin === 0).length, bias(list, (r) => r.exp - r.actual), mae(list, (r) => r.exp - r.actual), bias(list, (r) => r.exp / (r.minFactor || 1) - r.actual)]; }));
}
line('### By position (the projection against the figure, points; a G reads at SG, an F at SF)');
line();
table(['Position', 'n', 'bias', 'MAE'], ['PG', 'SG', 'SF', 'PF', 'C'].map((pos) => { const rows = extra.filter((r) => r.market === 'pts' && r.envPos === pos); return [pos, rows.length, bias(rows, (r) => r.exp - r.actual), mae(rows, (r) => r.exp - r.actual)]; }).filter((r) => r[1]));
line('### By minutes actually played (points): the projection cannot know a short night');
line();
table(['Minutes', 'n', 'avg projected', 'avg actual', 'bias', 'MAE'], [['under 15', 0, 15], ['15–24', 15, 25], ['25–31', 25, 32], ['32+', 32, 99]].map(([label, lo, hi]) => { const rows = extra.filter((r) => r.market === 'pts' && r.actualMin != null && r.actualMin >= lo && r.actualMin < hi); return [label, rows.length, f1(mean(rows.map((r) => r.exp))), f1(mean(rows.map((r) => r.actual))), bias(rows, (r) => r.exp - r.actual), mae(rows, (r) => r.exp - r.actual)]; }));

// ---- the slate ----
line(`# The slate of ${DATE}`);
line();
const board = boards[DATE];
if (!board) line(`No graded board for ${DATE}.`);
else {
  for (const g of board.games) {
    const r = results[g.id];
    line(`## ${g.away} ${r?.awayScore ?? ''} @ ${g.home} ${r?.homeScore ?? ''}${g.tally ? ` · plays over the floor ${g.tally.hit} / ${g.tally.of}` : ''}`);
    line();
    for (const side of [g.sides[g.away], g.sides[g.home]].filter(Boolean)) {
      const out = side.out?.length ? side.out.map((o) => `${o.name} (${o.status}${o.detail ? `, ${o.detail}` : ''})`).join('; ') : 'nobody';
      const totals = {}; for (const p of r.players.filter((x) => x.team === side.team && x.played)) for (const k of ['pts', 'reb', 'ast', 'tpm']) totals[k] = (totals[k] || 0) + p[k];
      line(`### ${side.team} (${side.venue === 'H' ? 'home' : 'away'}) · out: ${out}`);
      line();
      line(`Team tonight: expected ${Object.entries(side.teamProj || {}).filter(([k]) => ['pts', 'reb', 'ast', 'tpm'].includes(k)).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}; got pts ${totals.pts}, reb ${totals.reb}, ast ${totals.ast}, tpm ${totals.tpm}${Object.keys(side.scale || {}).length ? `; the side scaled down on ${Object.entries(side.scale).map(([k, v]) => `${k} × ${v}`).join(', ')}` : ''}.`);
      line();
      if (side.picks?.length) { line(`Best plays (the strip): ${side.picks.map((p) => `${p.player} ${p.side} ${p.line} ${p.label} at ${pct(p.p)} → ${p.actual ?? 'DNP'} ${p.hit == null ? '' : p.hit ? '✓' : '✗'}`).join('; ')}.`); line(); }
      const rows = side.players.filter((p) => p.ranges && Object.keys(p.ranges).length).map((p) => { const line = r.players.find((x) => normName(x.name) === p.key && x.team === side.team) || null; return { p, line }; }).sort((a, b) => (b.line?.min ?? -1) - (a.line?.min ?? -1));
      table(['Player', 'min (tonight)', ...STATS.flatMap((m) => [`${m} exp (floor–ceil)`, 'got']), 'moved by'], rows.map(({ p, line: l }) => {
        const cells = STATS.flatMap((m) => { const x = p.ranges[m]; const got = l && l.played !== false ? statOf(l, m) : null; const mark = got == null ? 'DNP' : x ? (got < x.floor ? `**${got}** ↓` : got > x.ceiling ? `**${got}** ↑` : `${got}`) : `${got}`; return [x ? `${x.exp} (${x.floor}–${x.ceiling})` : '—', mark]; });
        const moved = [];
        if (p.minutes && p.minutes.factor !== 1) moved.push(`min ${p.minutes.tonight} vs ${p.minutes.base} behind the rate × ${p.minutes.factor}`);
        for (const m of STATS) { const x = p.ranges[m]; if (x?.lift) moved.push(`${m} +${x.lift} (${(x.liftFrom || []).join(', ')} out)`); }
        if (p.without) moved.push(`w/o ${p.without.names.join(' + ')} ${p.without.n} g × ${p.without.weight}`);
        const mu = p.ranges.pts?.matchup; if (mu != null && mu !== 1) moved.push(`matchup × ${mu} at ${p.envPos}`);
        return [`${p.player} (${p.pos}${p.out ? ', out' : ''})`, `${p.minutes?.tonight ?? '—'} (${l?.min ?? 'DNP'})`, ...cells, moved.join('; ') || '—'];
      }));
    }
  }
  line('### The slate’s biggest surprises (his figure against his range, in his own spread)');
  line();
  const day = extra.filter((r) => r.slate === DATE && r.sd > 0).sort((a, b) => Math.abs(z(b)) - Math.abs(z(a)));
  table(['Player', 'market', 'projected (floor–ceiling)', 'got', 'z', 'minutes', 'rate', 'matchup', 'team', 'lift'], day.slice(0, 20).map((r) => [`${r.player} (${r.team} ${r.pos} vs ${r.opp})`, r.market, `${r.exp} (${r.floor}–${r.ceiling})`, r.actual, f2(z(r)), r.actualMin, r.rate, r.matchup ?? '—', r.teamScale ?? '—', r.lift || '—']));
  const dayPred = pred.filter((r) => r.slate === DATE);
  line(`On the slate: ${dayPred.length} projections, bias ${bias(dayPred, (r) => r.proj - r.actual)}, MAE ${mae(dayPred, (r) => r.proj - r.actual)}; the season window alone bias ${bias(dayPred, (r) => (r.ownSeason == null ? null : r.ownSeason - r.actual))}, MAE ${mae(dayPred, (r) => (r.ownSeason == null ? null : r.ownSeason - r.actual))}; last ten alone MAE ${mae(dayPred, (r) => (r.own10 == null ? null : r.own10 - r.actual))}.`);
  line();
  const dayPlays = graded.find((g) => g.key === DATE);
  if (dayPlays) { const s = sum.bySlate.find((x) => x.key === DATE); line(`The chance read on the slate: ${s.plays} plays, said ${pct(s.all.said)}, hit ${pct(s.all.hit)} (Brier ${s.all.brier}); on the board ${s.board.n}, said ${pct(s.board.said)}, hit ${pct(s.board.hit)}.`); line(); }
}

// The calibration the site learns from its graded nights (lib/picks/calibration.js), walked forward: each night printed
// through the fit learned on the nights before it (refitted every night, every seven over a long replay), only the
// keys whose own held-out check passed; the stated and printed chances graded side by side.
{
  line('## The calibration, walked forward (lib/picks/calibration.js)');
  line();
  const REFIT = graded.length > 40 ? 7 : 1;
  let cal = null; const plays = []; const rungsOut = [];
  for (let i = 0; i < graded.length; i++) {
    if (i > 0 && i % REFIT === 0) cal = calibrationOf(graded.slice(0, i));
    for (const x of graded[i].plays) plays.push({ market: x.market, side: x.side, stated: x.p, printed: playChance(cal, x.market, x.side, x.p), hit: x.hit, fitted: !!cal });
    for (const r of graded[i].rungs) rungsOut.push({ market: r.market, stated: r.p, printed: calibrated(rungFit(cal, r.market), r.p), hit: r.hit, fitted: !!cal });
  }
  const brier = (rows, k) => r4(mean(rows.map((r) => (r[k] - r.hit) ** 2)));
  const band = (rows, k, lo, hi) => { const list = rows.filter((r) => r[k] >= lo && r[k] < hi); return list.length ? `${list.length} · ${pct(mean(list.map((r) => r[k])))} → ${pct(mean(list.map((r) => r.hit)))}` : '—'; };
  const report = (label, rows) => {
    const on = rows.filter((r) => r.fitted);
    line(`**${label}** (${on.length} graded after the first fit, ${on.filter((r) => r.printed !== r.stated).length} of them printed calibrated; refit every ${REFIT} night${REFIT === 1 ? '' : 's'}):`);
    line();
    table(['Chance', 'Brier', '50–60%: n · said → hit', '60–70%', '70–80%', '80%+'], [['As stated', 'stated'], ['As printed', 'printed']].map(([l, k]) => [l, brier(on, k), band(on, k, 0.5, 0.6), band(on, k, 0.6, 0.7), band(on, k, 0.7, 0.8), band(on, k, 0.8, 1.01)]));
    const markets = [...new Set(on.map((r) => r.market))];
    table(['Market', 'graded', 'printed calibrated', 'Brier as stated', 'Brier as printed'], markets.map((m) => { const list = on.filter((r) => r.market === m); return [m, list.length, list.filter((r) => r.printed !== r.stated).length, brier(list, 'stated'), brier(list, 'printed')]; }));
  };
  report('Plays', plays);
  report('Ladder rungs', rungsOut);
  const last = calibrationOf(graded);
  line(`The calibration over every night replayed (${last.nights} nights, ${last.plays} plays, ${last.rungs} rungs): per read and market, what a stated 60% / 70% / 80% prints, the check on the last nights it never saw (Brier as stated → calibrated) and whether the board would print it.`);
  line();
  table(['Read', 'Key', 'n', 'a', 'b', '60%', '70%', '80%', 'check', 'printed'], [...Object.entries(last.reads.plays).map(([k, f]) => ['play', k, f]), ...Object.entries(last.reads.rungs).map(([k, f]) => ['rung', k, f])].map(([read, k, f]) => [read, k, f.n, f.a, f.b, pct(calibrate(f, 0.6)), pct(calibrate(f, 0.7)), pct(calibrate(f, 0.8)), f.check ? `${f.check.stated} → ${f.check.calibrated} (${f.check.n})` : '—', f.use ? 'yes' : 'no']));
}
// The site's big-game read graded (`--big`): said against landed per mark, and the night's five likeliest.
if (process.argv.includes('--big')) {
  const out = {};
  for (const k of [...new Set(bigRows.map((r) => `${r.market}|${r.mark}`))]) {
    const xs = bigRows.filter((r) => `${r.market}|${r.mark}` === k);
    const top = [...new Set(xs.map((r) => r.slate))].flatMap((s) => xs.filter((r) => r.slate === s).sort((a, b) => b.p - a.p).slice(0, 5));
    out[k] = { n: xs.length, said: r3(mean(xs.map((r) => r.p))), landed: r3(mean(xs.map((r) => r.hit))), brier: r4(mean(xs.map((r) => (r.p - r.hit) ** 2))), top5: { said: r3(mean(top.map((r) => r.p))), landed: r3(mean(top.map((r) => r.hit))) } };
  }
  fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-big.json`), JSON.stringify(out, null, 1));
}
// Every graded chance as stated (`--graded`), the shape the site's `/api/nba/scorecard?rows=1` exports.
if (process.argv.includes('--graded')) fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-graded.json`), JSON.stringify({ rows: { plays: graded.flatMap((g) => g.plays.map((x) => ({ slate: g.key, key: x.key, market: x.market, side: x.side, line: x.line, p: x.p, odds: x.odds, onBoard: x.onBoard, hit: x.hit }))), rungs: graded.flatMap((g) => g.rungs.map((r) => ({ slate: g.key, key: r.key, market: r.market, line: r.line, p: r.p, model: r.model, emp: r.emp, main: r.main, hit: r.hit }))) } }));
fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}.md`), md.join('\n'));
fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-summary.json`), JSON.stringify(sum, null, 1));
const cols = Object.keys(extra[0] || {}).filter((k) => k !== 'minutes');
fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-rows.csv`), [cols.join(','), ...extra.map((r) => cols.map((c) => JSON.stringify(Array.isArray(r[c]) ? r[c].join('+') : r[c] ?? '')).join(','))].join('\n'));
console.log(md.join('\n'));
if (FEATURES && featCols) fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-features.csv`), [['slate', 'espnId', 'key', 'team', 'y_pts', 'y_reb', 'y_ast', 'y_tpm', 'y_min', ...featCols].join(','), ...featRows].join('\n'));
if (MARKS) fs.writeFileSync(path.join(OUT, `nba-${DATE}${TAG}-marks.csv`), ['slate,espnId,key,team,market,mark,p,exp,actual', ...markRows].join('\n'));
console.error(`written ${OUT}/nba-${DATE}.md, -summary.json and -rows.csv`);
