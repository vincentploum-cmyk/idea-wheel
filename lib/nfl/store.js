// Storage for the NFL board: the shared store (lib/picks/store.js) keyed by week:
//   nfl/calendar/<season>.json                ESPN's week calendar
//   nfl/<season>/<wk>/{schedule,sheets-index,propfinder}.json, sheets/<id>.json, results/<gameId>.json
//   nfl/meta/*.json
// <wk> is w07 for a regular-season week, p1 … p4 for the postseason.
import { readJson, writeJson, listNames } from '../nhl-store';
import { makeStore } from '../picks/store';
import { todayET, weekForDate, weekByRule, shiftWeek, weekFromFileName, seasonOfDate, weekLabel, weekPast } from './week';
import { fetchWeek, fetchSummary, fetchInjuries } from './espn';
import { parseCheatSheet, countByGroup } from './cheatsheet';
import { parseDetailedPages } from './cheatsheet-detailed';
import { pullWeek, propfinderConfigured } from './propfinder-nfl';
import { pfGetJson } from '../nhl-data/propfinder-api';
import { pullLivePrices, dueGames, withLivePrices } from './live-prices';
import { shuffleOf, actualFor, statOf, ownWindows } from './picks';
import { buildBoard } from './build';
import { nflMispricedRows } from './mispriced';
import { MARKET_KEYS, labelOf } from './markets';
import { digestPages, DIGEST_V } from './matchups';
import { mergeLeanLog, leanHit, leanSummary, LEAN, LEAN_RECORD } from './tendencies';
import { createHash, randomUUID } from 'node:crypto';
import { freezeAccuracy, gradeAccuracy, accuracySummary, walkForwardCalibration, accuracyActual, snapshotTime, walkForwardProjections, ACCURACY_VERSION, pregameWindow } from './accuracy-v2';

export const weekKey = ({ week, type }) => (type === 3 ? `p${week}` : `w${String(week).padStart(2, '0')}`);
export const CALENDAR = (season) => `nfl/calendar/${season}.json`;
export { shiftWeek, weekByRule };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (what) => Object.assign(new Error(`bad ${what}`), { status: 400 });
const int = (v) => (/^\d+$/.test(String(v)) ? Number(v) : NaN);

/**
 * The week to show for a date: the stored calendar when fetched, else the kickoff rule. A week named outright (the
 * routes pass theirs from the query) is checked here, since it becomes a store folder and ESPN's season type: the
 * regular season's 18 weeks or the postseason's 5 (ESPN numbers the Super Bowl week 5), in a four-digit season.
 * Anything else throws with `status: 400` (preseason type 1 would otherwise be filed over the regular week's folder).
 */
export async function resolveWeek({ date = todayET(), season = null, week = null, type = null } = {}) {
  if (!DATE_RE.test(String(date)) || Number.isNaN(Date.parse(`${date}T12:00:00Z`))) throw bad('date');
  const named = (v) => v != null && v !== '';
  if (named(week)) {
    const s = named(season) ? int(season) : seasonOfDate(date);
    const w = int(week);
    const t = named(type) ? int(type) : 2;
    if (!(s >= 2000 && s <= 2100)) throw bad('season');
    if (!((t === 2 && w >= 1 && w <= 18) || (t === 3 && w >= 1 && w <= 5))) throw bad('week');
    return { season: s, week: w, type: t };
  }
  const s = seasonOfDate(date);
  const cal = await readJson(CALENDAR(s));
  const w = weekForDate(date, cal?.windows || null);
  // Before kickoff the board opens on week 1; after the Super Bowl it stays on the last week.
  if (w.type === 1) return { season: s, week: 1, type: 2 };
  return { season: w.season, week: w.week, type: w.type };
}

/** resolveWeek for a route: `{ wk }`, or `{ reply }` (a JSON 400) when the query names no real week; other errors throw. */
export async function weekOrReply(args) {
  try { return { wk: await resolveWeek(args) }; } catch (err) {
    if (err?.status === 400) return { reply: Response.json({ error: err.message }, { status: 400 }) };
    throw err;
  }
}

const store = makeStore({
  sport: 'nfl',
  slateKey: (wk) => `${wk.season}/${weekKey(wk)}`,
  seasonOf: (wk) => wk.season,
  resolveSlate: resolveWeek,
  slateLabel: (wk) => weekLabel(wk),
  sameSlate: (a, b) => !!a && !!b && a.season === b.season && a.week === b.week && a.type === b.type,
  /** The week from the file's name (wk7 / week-7 / a date), else this week. */
  slateFromFileName: async (fileName) => {
    const hint = weekFromFileName(fileName);
    // A name that reads as no real week (wk25) or date (2026-99-99) falls back, as a name with no hint does.
    if (hint.week) { try { return await resolveWeek({ season: hint.season || (hint.date ? seasonOfDate(hint.date) : null), week: hint.week }); } catch { /* the date, below */ } }
    if (hint.date) { try { return await resolveWeek({ date: hint.date }); } catch { /* this week */ } }
    return resolveWeek({});
  },
  fetchSchedule: async (wk) => {
    const got = await fetchWeek(wk.season, wk.week, wk.type);
    if (!got) return null;
    if (got.calendar?.length) await writeJson(CALENDAR(wk.season), { season: wk.season, fetchedAt: got.fetchedAt, windows: got.calendar });
    // ESPN's scoreboard carries no `odds` once a game is played: the line last stored stays, since the projections and
    // the graded picks of a final are rebuilt from this schedule (the total, the spread).
    const prev = new Map(((await readJson(store.P.schedule(wk)))?.games || []).filter((g) => g.odds).map((g) => [String(g.id), g.odds]));
    const games = got.games.map((g) => (g.odds == null && prev.has(String(g.id)) ? { ...g, odds: prev.get(String(g.id)) } : g));
    return { games, extra: { season: wk.season, week: wk.week, type: wk.type, byes: got.byes }, fetchedAt: got.fetchedAt };
  },
  fetchSummary,
  /**
   * ESPN's league injury feed, the second word on who plays (lib/picks/injuries.js applyEspnInjuries); read while the week
   * has a game to play. The feed is today's, so a week whose dates are past is never read again (a game never marked
   * final, or no schedule stored, must not put today's report on it).
   */
  fetchInjuries: () => fetchInjuries(),
  injuriesLive: (wk, schedule) => !weekPast(wk) && (!schedule?.games?.length || schedule.games.some((g) => !g.final)),
  parseCheatSheet, countByGroup,
  parseOcrPages: parseDetailedPages,
  /** The weeks around this one, nearest first: their PropFinder pull is the roster when this week has none. */
  nearSlates: (wk) => [1, -1, 2, -2, 3, -3].map((d) => shiftWeek(wk, d)).filter(Boolean),
  pullSlate: pullWeek,
  // PropFinder's matchup pages, digested for the board (lib/nfl/matchups.js: they feed the projections, hand-set).
  digestPages,
  digestVersion: DIGEST_V,
  buildBoard,
  propfinderConfigured,
  shuffleOf, actualFor, statOf, ownWindows, marketKeys: MARKET_KEYS, marketLabels: Object.fromEntries(MARKET_KEYS.map((k) => [k, labelOf(k)])),
});

export const { ensureSchedule, ensureInjuries, loadResults, listSheets, deleteSheet, rereadSheet, boardFor, shuffleFor, scorecardFor, statusFor, extraFor } = store;
// The week's stored files as they are (lib/nfl/first-td-results.js replays a past week from them).
export const { P, loadSheets } = store;

/** A stored week folder name (w07, p1) back to its slate. */
export function weekFromKey(season, name) {
  const m = /^(w|p)(\d{1,2})$/.exec(name || '');
  if (!m) return null;
  return { season: Number(season), week: Number(m[2]), type: m[1] === 'p' ? 3 : 2 };
}
export const pullPropfinderWeek = store.pullPropfinder;

/** Store a cheat sheet for the week given, else the one its name says, else this week. */
export async function ingestCheatSheet({ buffer, text, fileName, week = null, season = null, type = null, source = 'upload' }) {
  const slate = week ? await resolveWeek({ season, week, type }) : null;
  const r = await store.ingestCheatSheet({ buffer, text, fileName, slate, source });
  return { ...r, week: r.slate };
}

/** Which weeks hold stored data (for the week picker's dots). */
export async function weeksWithData(season) {
  const names = await listNames(`nfl/${season}`).catch(() => []);
  return names.filter((n) => /^(w\d{2}|p\d)$/.test(n)).sort();
}

/**
 * A stored week as the audit replays it (tools/audit/nfl-audit.mjs --pf; Vincent, 2026-11-01: "Backtest it with the real
 * PropFinder data"): the PropFinder pull as stored (no injury feed or override on top), the cheat sheets, the schedule and,
 * from the pull's extra, every team's stats rows as published (each window, position and slot). The players' extra fields
 * stay out (the board does not read them, and they are most of the bytes). null when the week holds nothing.
 */
export async function exportWeek(wk) {
  const [pull, sheets, schedule, extraIndex] = await Promise.all([readJson(store.P.propfinder(wk)), store.loadSheets(wk), readJson(store.P.schedule(wk)), readJson(store.P.propfinderExtraIndex(wk))]);
  if (!pull && !sheets.length && !schedule) return null;
  const teams = {};
  const abbrs = extraIndex ? [...new Set([...(pull?.data?.players || []).map((p) => p.team), ...Object.values(extraIndex.players || {}).map(([, a]) => a)].filter(Boolean))] : [];
  for (const abbr of abbrs) {
    const x = await readJson(store.P.propfinderExtra(wk, abbr));
    if (x?.teams?.[abbr]) teams[abbr] = x.teams[abbr];
  }
  // The cheat-sheet pages the pull kept (lib/nfl/propfinder-nfl.js `pages`), whole.
  const pages = {};
  for (const name of Object.keys(pull?.pages || {})) { const x = await readJson(store.P.propfinderPage(wk, name)); if (x) pages[name] = x.data; }
  return { week: wk, exportedAt: new Date().toISOString(), pull, sheets, schedule, extraTeams: Object.keys(teams).length ? teams : null, pages: Object.keys(pages).length ? pages : null };
}

// ── The lists' prices through the day (lib/nfl/live-prices.js) ─────────────────────────────────────────────────────────────
const livePricesPath = (wk) => `nfl/${wk.season}/${weekKey(wk)}/live-prices.json`;
let pricesRunning = null;

/** The scheduler's look (every ten minutes): the prices of the games that are due one. One at a time; nothing read when none is due. */
export function refreshLivePrices(wk, { get = pfGetJson, now = Date.now } = {}) {
  if (!propfinderConfigured()) return Promise.resolve({ skipped: 'PropFinder credentials are not configured' });
  if (pricesRunning) return pricesRunning;
  pricesRunning = (async () => {
    const [schedule, live] = await Promise.all([readJson(store.P.schedule(wk)), readJson(livePricesPath(wk))]);
    if (!dueGames(schedule?.games, live, now()).length) return { pulled: [], skipped: 'no game is due new prices' };
    const pull = await readJson(store.P.propfinder(wk));
    if (!pull?.data?.players?.length) return { pulled: [], skipped: 'no PropFinder pull for the week yet' };
    const { live: next, ...out } = await pullLivePrices({ games: schedule.games, players: pull.data.players, live, get, now });
    if (out.pulled.length) await writeJson(livePricesPath(wk), next, { gzip: true });
    return { ...out, at: next.at };
  })().finally(() => { pricesRunning = null; });
  return pricesRunning;
}

/** The board as the page shows it, the newest prices on its lists; the stored prices when the file cannot be read. */
export async function withPrices(wk, board) {
  try { return withLivePrices(board, await readJson(livePricesPath(wk))); }
  catch (err) { console.warn('[nfl] live prices not read:', err?.message || err); return board; }
}

// ── Team Tendencies' lean, logged before each kickoff and graded (lib/nfl/tendencies.js) ──────────────────────────────────
// A week's stored pull is overwritten after its games (the Tuesday pull lands in the same folder with the next week's lines
// and the ranks with the week's own games in them), so the lean is graded off a log written before each kickoff:
// `nfl/<season>/<wk>/leans.json`, a game taking the newest board's rows until it starts and never written after.
const leansPath = (wk) => `nfl/${wk.season}/${weekKey(wk)}/leans.json`;
const LEAN_LOG_GAP_MS = 10 * 60 * 1000;
const leanLogAt = new Map();
const leanLogQueue = new Map();

/** The board's lean rows merged into the week's pre-game log. { logged, frozen, late } or { skipped }. */
export async function logLeans(wk, { board = null } = {}) {
  const key = `${wk.season}/${weekKey(wk)}`;
  const run = async () => {
    const b = board || await boardFor(wk, { refresh: false });
    const games = b?.games || [];
    if (!games.some((g) => !g.final && !(g.date && Date.parse(g.date) <= Date.now()))) return { logged: 0, skipped: 'every game has started' };
    // Independent, immutable observations; a failed audit must never break the live board.
    try { await captureAccuracy(wk, b); }
    catch (err) { console.warn('[nfl] accuracy snapshot failed:', err.message); }
    const prev = await readJson(leansPath(wk));
    const { log, logged, frozen, late } = mergeLeanLog(prev, { rows: b.leans || [], games, pullAt: b.sources?.propfinder?.at ?? null });
    if (logged) await writeJson(leansPath(wk), { ...log, season: wk.season, week: wk.week, type: wk.type });
    return { logged, frozen, late, rows: (b.leans || []).length };
  };
  const prior = leanLogQueue.get(key) || Promise.resolve();
  const next = prior.catch(() => {}).then(run);
  leanLogQueue.set(key, next);
  try { return await next; } finally { if (leanLogQueue.get(key) === next) leanLogQueue.delete(key); }
}

/** The log written from a page's board, at most every LEAN_LOG_GAP_MS a week (the pulls write it too). Never throws. */
export function queueLeanLog(wk, board) {
  if (!board?.games?.some((g) => !g.final)) return;
  const key = `${wk.season}/${weekKey(wk)}`;
  if (Date.now() - (leanLogAt.get(key) || 0) < LEAN_LOG_GAP_MS) return;
  leanLogAt.set(key, Date.now());
  logLeans(wk, { board }).catch((err) => console.warn('[nfl] leans log failed:', err.message));
}

const wkOfKey = (season, k) => (k[0] === 'p' ? { season, week: Number(k.slice(1)), type: 3 } : { season, week: Number(k.slice(1)), type: 2 });

/**
 * The season's logged leans graded against the stored box scores: { season, weeks, logged, rows (with `hit` and `actual`),
 * summary (leanSummary), byWeek, record (the audit's) }. A row whose player has no figure (did not play) or lands on the
 * line is left ungraded.
 */
export async function leansReport({ season }) {
  const keys = await weeksWithData(season);
  const graded = [];
  const byWeek = [];
  const logged = { weeks: 0, games: 0, rows: 0 };
  for (const k of keys) {
    const wk = wkOfKey(season, k);
    const log = await readJson(leansPath(wk));
    if (!log?.games) continue;
    logged.weeks++;
    const mine = [];
    for (const [gameId, g] of Object.entries(log.games)) {
      logged.games++; logged.rows += (g.rows || []).length;
      const result = await readJson(store.P.result(wk, gameId));
      for (const r of g.rows || []) {
        const line = result ? actualFor(result, { key: r.key, player: r.player, team: r.team }) : undefined;
        const actual = line && line.played !== false ? statOf(line, r.market) : null;
        const hit = result ? leanHit(r, actual) : null;
        mine.push({ ...r, week: k, loggedAt: g.at, actual: actual ?? null, hit, final: !!result });
      }
    }
    graded.push(...mine);
    byWeek.push({ week: k, ...leanSummary(mine) });
  }
  return { season, builtAt: new Date().toISOString(), logged, summary: leanSummary(graded), byWeek, record: LEAN_RECORD, lean: LEAN, rows: graded };
}



// Prospective, immutable snapshots. A game is graded against the newest observation
// made before the recorded and final schedule kickoff. Separate objects avoid a
// read/modify/write race with another request or process overwriting a frozen game.
const accuracyRoot = wk => `nfl/${wk.season}/${weekKey(wk)}/accuracy-v2`;
const accuracyDir = (wk,id) => `${accuracyRoot(wk)}/${id}`;
const accuracyHashes = new Map();
async function captureAccuracy(wk, board) {
  const now = Date.now();
  const { log, skipped, late } = freezeAccuracy(null, board, now, nflMispricedRows(board, { now }));
  let written=0;
  for (const [id, game] of Object.entries(log.games)) {
    if (!/^\d+$/.test(id)) continue; // ESPN's stable game ID; never use a user path
    const dir = accuracyDir(wk,id);
    const { at, ...content } = game;
    const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    if (accuracyHashes.get(dir) === hash) continue;
    const path = `${dir}/${Date.parse(at)}-${randomUUID()}.json`;
    await writeJson(path, { ...game, version: log.version }, { gzip: true });
    accuracyHashes.set(dir,hash);
    written++;
    // Bound the in-process optimization; correctness never depends on it.
    if (accuracyHashes.size > 512) accuracyHashes.delete(accuracyHashes.keys().next().value);
  }
  return { written, observed: Object.keys(log.games).length, skipped, late };
}

// A scheduled watch captures close-to-kickoff forecasts even if nobody opens the board.
// Outside the pregame window it only reads the cached schedule; it never forces a PropFinder pull.
export async function snapshotUpcomingAccuracy(wk) {
  const schedule=await readJson(store.P.schedule(wk));
  if (!pregameWindow(schedule?.games)) return { skipped: 'no scheduled kickoff in the next 90 minutes' };
  const board=await boardFor(wk,{refresh:true});
  if (board.error) throw new Error(board.error);
  return captureAccuracy(wk,board);
}

async function latestAccuracy(wk,g) {
  if (!/^\d+$/.test(String(g.id))) return null;
  const dir=accuracyDir(wk,g.id), kickoff=snapshotTime(g.date);
  if (!Number.isFinite(kickoff)) return null;
  const names=(await listNames(dir)).filter(n=>/^\d{13}-[a-f0-9-]+\.json$/.test(n)&&Number(n.slice(0,13))<kickoff).sort().reverse();
  for (const name of names) {
    const shot=await readJson(`${dir}/${name}`);
    if (shot?.version===ACCURACY_VERSION && snapshotTime(shot.at)===Number(name.slice(0,13)) &&
        snapshotTime(shot.pullAt)<=snapshotTime(shot.at) && snapshotTime(shot.at)-snapshotTime(shot.pullAt)<=8*86400000 && snapshotTime(shot.at)<snapshotTime(shot.kickoff) &&
        shot.away===g.away && shot.home===g.home) return shot;
  }
  return null;
}

export async function accuracyReport({ season, rows = false }) {
  const graded = [], byWeek = [];
  let capturedGames = 0, finalGames = 0, missedFinals = 0, missingResults = 0, ungraded = 0;
  for (const key of await weeksWithData(season)) {
    const wk = wkOfKey(season, key);
    const [schedule, dirs] = await Promise.all([readJson(store.P.schedule(wk)),listNames(accuracyRoot(wk))]);
    const captured = new Set(dirs);
    const mine = [];
    let weekCaptured = 0, weekFinal = 0, weekMissed = 0, weekUngraded = 0;
    for (const g of schedule?.games || []) {
      // Ignore games before the feature was deployed: they count as missed, never reconstructed.
      const game = captured.has(String(g.id)) ? await latestAccuracy(wk,g) : null;
      if (!game) { if (g.final) { missedFinals++; weekMissed++; } continue; }
      capturedGames++; weekCaptured++;
      if (!g.final) continue;
      const result = await readJson(store.P.result(wk, g.id));
      if (!result?.final) { missingResults++; continue; }
      finalGames++; weekFinal++;
      const entries = gradeAccuracy(game, row => {
        const actual=accuracyActual(result,row,actualFor,statOf);
        if (!Number.isFinite(actual)) { ungraded++; weekUngraded++; }
        return actual;
      }).map(row => ({ ...row, game: String(g.id), week: key, capturedAt: game.at, model: game.model }));
      mine.push(...entries);
    }
    graded.push(...mine);
    byWeek.push({ week: key, capturedGames: weekCaptured, finalGames: weekFinal, missedFinals: weekMissed, ungraded: weekUngraded, summary: accuracySummary(mine) });
  }
  return { season, capturedGames, finalGames, missedFinals, missingResults, ungraded, summary: accuracySummary(graded), calibration: walkForwardCalibration(graded), projectionCalibration: walkForwardProjections(graded), byWeek, ...(rows ? { rows: graded } : {}) };
}
