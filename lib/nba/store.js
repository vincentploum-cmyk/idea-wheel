// Storage for the NBA board: the shared store (lib/picks/store.js) keyed by the slate date (ET):
//   nba/<date>/{schedule,sheets-index,propfinder}.json, sheets/<id>.json, results/<gameId>.json
//   nba/meta/*.json
import { teamWithout } from '../picks/out-boosts';
import { listNames, readJson, writeJson, pathRevision } from '../nhl-store';
import { todayET, DATE_RE, addDays } from '../nhl-data/util';
import { normName } from '../nhl-data/names';
import { makeStore } from '../picks/store';
import { fetchDay, fetchSummary, fetchInjuries, seasonOfDate } from './espn';
import { fetchLineups } from './rotowire';
import { parseCheatSheet, countByGroup } from './cheatsheet';
import { parseNbaPages } from './cheatsheet-ocr';
import { pullSlate, propfinderConfigured, readDefensiveMatchups } from './propfinder-nba';
import { startersCheck } from './starters-check';
import { buildBoard, shuffleOf, actualFor, statOf, ownWindows, COCKTAIL } from './picks';
// The learned read's trees (lib/nba/model.js; tools/audit/nba_model_fit.py writes the file). Server side only: the pages never load it.
import MODEL from './model-trees.json';
import { MARKET_KEYS, labelOf } from './markets';
import { firstBasketRecord, buildFirstBasketBoard } from './firstbasket';
import { gradeFirst, firstResultsPayload, firstNightUsable, FIRST_RESULTS_VERSION } from '../picks/first-results';
import { positionBook, vsPositionRows, seasonProfiles, likeHim, POS_TABS } from './vs-position';
import { nightPositions, nightBook, nightsOfGames, NIGHT_POSITIONS_VERSION } from './night-positions';
import { withPositionEdges } from './position-edge';
import { q1Book, withQ1Reads } from './quarter';
import { mergeLog, gradeExperiments, started } from '../picks/experiments';
import { mergeClvLog, gradeClv } from '../picks/clv';
import { modelFlags } from '../model-flags';

export { seasonOfDate };

/** The slate for a date: { date } (today in ET when none is given). */
export async function resolveSlate({ date = null } = {}) {
  return { date: date && DATE_RE.test(date) ? date : todayET() };
}

/** A date in the file's name ("props-2026-10-21.csv", "slate_20261021.xlsx"), else today. */
export function dateFromFileName(name) {
  const d = String(name || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
  return d ? `${d[1]}-${d[2]}-${d[3]}` : null;
}

/** How long after a tip the lineups are still read: RotoWire confirms some fives at the tip itself. */
export const LINEUPS_AFTER_TIP_MS = 20 * 60 * 1000;
/**
 * RotoWire lists tonight's lineups alone: read while the slate is today and a game is still to start, or tipped within
 * LINEUPS_AFTER_TIP_MS (until 2026-12-06 the reads stopped at the last tip: a five confirmed at the tip stayed "expected").
 * The refresh route's `only=lineups` says so.
 */
export const lineupsLive = (s, schedule, now = Date.now()) => {
  if (s.date !== todayET()) return false;
  const games = schedule?.games || [];
  if (!games.length) return true;
  return games.some((g) => !g.final && (!g.state || g.state === 'pre' || (g.date && now - Date.parse(g.date) < LINEUPS_AFTER_TIP_MS)));
};

const store = makeStore({
  sport: 'nba',
  slateKey: (s) => s.date,
  seasonOf: (s) => seasonOfDate(s.date),
  resolveSlate,
  slateLabel: (s) => s.date,
  sameSlate: (a, b) => !!a && !!b && a.date === b.date,
  // Every line keeps where it opened across the night's pulls, a started game its lines from before tip (lib/picks/line-history.js).
  lineHistory: true,
  slateFromFileName: async (fileName) => resolveSlate({ date: dateFromFileName(fileName) }),
  parseOcrPages: parseNbaPages,
  /** The nights around this one, nearest first: their PropFinder pull is the roster when this night has none. */
  nearSlates: (s) => [-1, 1, -2, 2, -3, 3].map((d) => ({ date: addDays(s.date, d) })),
  fetchSchedule: async (s) => {
    const got = await fetchDay(s.date);
    if (!got) return null;
    return { games: got.games, extra: { date: s.date, seasonYear: got.seasonYear }, fetchedAt: got.fetchedAt };
  },
  fetchSummary,
  /** ESPN's league injury feed, the second word on who plays (lib/picks/injuries.js applyEspnInjuries); read while the slate is today or later. */
  fetchInjuries: () => fetchInjuries(),
  injuriesLive: (s, schedule) => s.date >= todayET() && !(schedule?.games?.length && schedule.games.every((g) => g.final)),
  /** RotoWire's starting lineups ("Expected" until confirmed), today's night alone: read until every game has started. */
  fetchLineups: () => fetchLineups(),
  lineupsLive,
  parseCheatSheet, countByGroup,
  pullSlate,
  buildBoard: (args) => buildBoard({ ...args, model: args.model === undefined ? MODEL : args.model }),
  propfinderConfigured,
  shuffleOf, actualFor, statOf, ownWindows, calibrate: true,
  // The market read's trust is refit on the graded nights the books priced both ways (lib/picks/calibration.js marketReadChecked).
  marketRead: COCKTAIL.marketRead || null,
  withoutSeason: COCKTAIL.withoutSeason,
  marketKeys: MARKET_KEYS, marketLabels: Object.fromEntries(MARKET_KEYS.map((k) => [k, labelOf(k)])),
});

export const { ensureSchedule, ensureInjuries, ensureLineups, loadResults, listSheets, deleteSheet, rereadSheet, shuffleFor, scorecardFor, statusFor, publicRefreshAllowed, loadOverrides, setOverride, extraFor, defensiveMatchupsFor } = store;

/**
 * PropFinder's starters (the Defensive Matchups answer stored with the night's pull) against ours: RotoWire's five and the
 * board's spot per player (lib/nba/starters-check.js). The answer is read again here, so a night pulled before the reader kept
 * the starters' details compares too. { slate, pulledAt, lineupsAt, teams, summary } or null without a stored answer.
 */
export async function startersCheckFor(slate) {
  const dm = await store.defensiveMatchupsFor(slate);
  if (!dm) return null;
  const rows = dm.answer ? readDefensiveMatchups(dm.answer).rows : dm.rows || [];
  const board = await store.boardFor(slate, { refresh: false });
  return { slate, pulledAt: dm.at || null, lineupsAt: board?.lineups?.at || null, ...startersCheck({ rows, lineups: board?.lineups || null, board }) };
}

/** A team's season without each of its players, off the slate's pull (lib/picks/out-boosts.js teamWithout); null when the pull has no log for the team. */
export async function teamWithoutFor(slate, team) {
  const pf = await store.pfFor(slate);
  const players = teamWithout(pf?.data?.players, team, seasonOfDate(slate.date));
  return players.length ? { team, season: seasonOfDate(slate.date), pulledAt: pf.at || null, players } : null;
}

/**
 * One player's card (lib/picks/store.js playerFor). What other players at each position did against tonight's opponent
 * comes in its own request (vsPositionCard below), so the card opens on its logs while the season is read.
 */
export async function playerFor(slate, key) {
  return store.playerFor(slate, key);
}

/**
 * What other players at each position did against the card's opponent this season (`vsPosition`, lib/nba/vs-position.js;
 * Vincent, 2026-10-31: "on the individual player card, I need to see what other players in the same position did"): the
 * opponent's stored games before the slate, every opposing player who played with his line, placed by the stored
 * PropFinder pulls of those nights (the depth chart's slot, else the roster position) — ESPN's box score knows only
 * G / F / C — and the card filters by position tab. The card asks for it beside its own payload
 * (`/api/nba/player?part=vs`): the season's box scores took some 150 reads, one after the other, and held the whole
 * card for seconds (2026-11-05). { vsPosition } (null when the read fails), or null without the player on the pull.
 */
export async function vsPositionCard(slate, key) {
  const [pf, schedule] = await Promise.all([readJson(store.P.propfinder(slate)), readJson(store.P.schedule(slate))]);
  const p = (pf?.data?.players || []).find((x) => x.key === key) || null;
  if (!p) return null;
  const nights = gameNightsFor(slate, p).catch((err) => { console.warn('[nba] player card: the nights’ positions could not be read:', err.message); return null; });
  const g = (schedule?.games || []).find((x) => x.away === p.team || x.home === p.team) || null;
  const opp = g ? (g.away === p.team ? g.home : g.away) : null;
  if (!opp) return { vsPosition: null, nights: await nights };
  let vsPosition = null;
  try { vsPosition = await vsPositionFor(slate, opp, { key: p.key, name: p.name }); } catch (err) { console.warn('[nba] player card: the opponent’s games could not be read:', err.message); }
  return { vsPosition, nights: await nights };
}

/**
 * The position he played on each night of his logs this season (`nights` on the `part=vs` payload, the label under each
 * bar of the card's graph; Vincent, 2026-12-16): each night's stored file (`nightPositionsFor`, kept like the rest of a
 * past night), six at a time, read beside the opponent's games so the card's own payload waits on none of them. Last
 * season's nights have no file and place nothing.
 */
async function gameNightsFor(slate, p) {
  const season = seasonOfDate(slate.date);
  const stored = new Set(await datesWithData());
  const days = [...new Set((p.games || []).map((g) => g?.day || g?.date).filter((d) => d && DATE_RE.test(d) && d < slate.date && seasonOfDate(d) === season && stored.has(d)))];
  const files = await mapLimit(days, 6, (d) => nightPositionsFor(d).catch(() => null));
  return nightsOfGames(p.games, Object.fromEntries(days.map((d, i) => [d, files[i]])), [p.key, normName(p.name)]);
}

// The opponent's games, the position book and the season's profiles, kept ten minutes per opponent and date; two cards
// opened together against one opponent share the read under way.
const vsMemo = new Map();
const VS_TTL_MS = 10 * 60 * 1000;
const profilesMemo = new WeakMap();   // the season's results (seasonResults' array) → every player's profile
async function vsBase(slate, opp) {
  const memoKey = `${slate.date}|${opp}`;
  const hit = vsMemo.get(memoKey);
  if (hit && (hit.pending || Date.now() - hit.at < VS_TTL_MS)) return hit.value;
  const value = (async () => {
    const season = seasonOfDate(slate.date);
    const dates = (await datesWithData()).filter((d) => d < slate.date && seasonOfDate(d) === season);
    const all = await seasonResults(dates);
    // Every player's averages this season before tonight, the card's own and the opposing players' alike (the purple rows).
    let profiles = profilesMemo.get(all);
    if (!profiles) { profiles = seasonProfiles(all, { through: slate.date }); profilesMemo.set(all, profiles); }
    const results = all.filter((r) => r.final && (r.away === opp || r.home === opp));
    const pullDates = [...new Set([slate.date, ...results.map((r) => r.date)])];
    const pulls = (await Promise.all(pullDates.map((d) => positionsOfNight(d, slate.date).catch(() => null)))).filter(Boolean);
    // Each night's own positions (nba/<date>/positions.json; built from the night's pull when not stored yet).
    const gameDates = [...new Set(results.map((r) => r.date))];
    const files = await Promise.all(gameDates.map((d) => nightPositionsFor(d, { results: all.filter((r) => r.date === d) }).catch(() => null)));
    const nights = Object.fromEntries(gameDates.map((d, i) => [d, files[i] ? nightBook(files[i]) : null]).filter(([, b]) => b));
    return { results, book: positionBook(pulls), nights, profiles, pulls: pulls.length };
  })();
  vsMemo.set(memoKey, { pending: true, value });
  try {
    const got = await value;
    vsMemo.set(memoKey, { at: Date.now(), value: got });
    return got;
  } catch (err) { vsMemo.delete(memoKey); throw err; }
}
async function vsPositionFor(slate, opp, player) {
  const base = await vsBase(slate, opp);
  const rows = vsPositionRows(base.results, { opp, through: slate.date, book: base.book, nights: base.nights, mine: { key: player?.key || null } });
  const me = base.profiles?.[player?.key] || (player?.name ? base.profiles?.[normName(player.name)] : null) || null;
  return { opp, through: slate.date, games: new Set(rows.map((r) => r.gameId)).size, rows, positions: POS_TABS, pulls: base.pulls, like: likeHim(rows, base.profiles || {}, me) };
}

/**
 * A night's PropFinder pull cut to what places a player (the roster positions, the depth chart): a past night's is kept
 * (NIGHT_TTL_MS, until a write under its date) instead of a pull of megabytes read again for a dozen keys a night.
 */
const pullMemo = new Map();   // date → { at, rev, value }
// A past night's whole pull (22-35 MB of JSON) is let go once cut, and two are read at a time: a card reads the opponent's
// every night, and some thirty pulls at once, each then cached ten minutes, held half a gigabyte (2026-12-21).
const PULLS_AT_ONCE = 2;
let pullsReading = 0; const pullsWaiting = [];
async function pullTurn(fn) {
  if (pullsReading >= PULLS_AT_ONCE) await new Promise((go) => { pullsWaiting.push(go); });   // its turn is handed on, still counted
  else pullsReading += 1;
  try { return await fn(); } finally { const next = pullsWaiting.shift(); if (next) next(); else pullsReading -= 1; }
}
const pullCuts = new Map();   // "date|rev" → the cut under way, shared by the requests that want it
async function positionsOfNight(date, slateDate) {
  const rev = pathRevision(`nba/${date}`);
  const hit = pullMemo.get(date);
  if (hit && hit.rev === rev && Date.now() - hit.at < NIGHT_TTL_MS) return hit.value;
  const cutKey = `${date}|${rev}`;
  if (!pullCuts.has(cutKey)) {
    pullCuts.set(cutKey, pullTurn(async () => {
      const pull = await readJson(store.P.propfinder({ date }), { keep: date >= todayET() });
      return pull ? { at: pull.at || null, data: { players: (pull.data?.players || []).map((x) => ({ key: x?.key, pos: x?.pos })), depth: pull.data?.depth || {} } } : null;
    }).finally(() => pullCuts.delete(cutKey)));
  }
  const value = await pullCuts.get(cutKey);
  if (value && date < slateDate) pullMemo.set(date, { at: Date.now(), rev, value });
  return value;
}
export const pullPropfinderSlate = store.pullPropfinder;

/**
 * Each night's positions (lib/nba/night-positions.js; Vincent, 2026-12-14): `nba/<date>/positions.json`, written once the
 * night's games are all final and their box scores stored (the refresh route after the overnight and morning schedule reads,
 * `only=positions` for a range). `nightPositionsFor` reads the stored file, else builds the night in memory from its pull,
 * RotoWire's lineups and the box scores (`results`: the night's, when the caller holds them), writing nothing.
 */
export const nightPositionsPath = (date) => `nba/${date}/positions.json`;
const nightPosMemo = new Map();   // date → { at, rev, value }
export async function nightPositionsFor(date, { results = null } = {}) {
  const rev = pathRevision(`nba/${date}`);
  const hit = nightPosMemo.get(date);
  if (hit && hit.rev === rev && Date.now() - hit.at < NIGHT_TTL_MS) return hit.value;
  let value = await readJson(nightPositionsPath(date));
  if (!value || value.version !== NIGHT_POSITIONS_VERSION) value = await buildNightPositions(date, { results });
  // A past night with nothing to place (no game, or not every box score stored yet) is kept too, until a write under its date.
  if (date < todayET()) nightPosMemo.set(date, { at: Date.now(), rev, value });
  return value;
}
async function buildNightPositions(date, { results = null } = {}) {
  const night = results || await resultsOfNight(date);
  if (!night?.length) return null;
  const sched = await readJson(store.P.schedule({ date }));
  const games = countedGames(sched);
  if (!games.length || games.some((g) => !g.final) || night.length < games.length) return null;
  const [pull, lineups] = await Promise.all([positionsOfNight(date, '9999-12-31'), readJson(store.P.lineups({ date }))]);
  return nightPositions({ date, results: night, pull, lineups, at: new Date().toISOString() });
}
/** The night's positions built and stored: { date, stored, counts, sameFives } or { date, stored: false, reason }. */
export async function ensureNightPositions(date, { force = false } = {}) {
  if (!force) {
    const have = await readJson(nightPositionsPath(date));
    if (have?.version === NIGHT_POSITIONS_VERSION) return { date, stored: false, reason: 'already stored', counts: have.counts };
  }
  const value = await buildNightPositions(date);
  if (!value) return { date, stored: false, reason: 'not every game final and stored' };
  await writeJson(nightPositionsPath(date), value);
  nightPosMemo.delete(date);
  const teams = Object.values(value.teams);
  return { date, stored: true, counts: value.counts, sameFives: teams.filter((t) => t.sameFive === true).length, teams: teams.length };
}

/** Store a cheat sheet for the date given, else the one its name says, else today. */
export async function ingestCheatSheet({ buffer, text, fileName, date = null, source = 'upload' }) {
  const slate = date ? await resolveSlate({ date }) : null;
  return store.ingestCheatSheet({ buffer, text, fileName, slate, source });
}

/** Which dates hold stored data. */
export async function datesWithData() {
  const names = await listNames('nba').catch(() => []);
  return names.filter((n) => DATE_RE.test(n)).sort();
}

/** The season to date graded and the board's calibration stored from it (the scorecard route's default range). */
let relearning = null;
export function relearnCalibration(to = todayET()) {
  if (relearning) return relearning;
  const from = `${seasonOfDate(to)}-10-01`;
  relearning = datesWithData()
    .then((dates) => scorecardFor(dates.filter((d) => d >= from && d <= to).slice(-200).map((date) => ({ date })), { from, to }, { save: true }))
    .then((report) => report.calibration || null)
    .finally(() => { relearning = null; });
  return relearning;
}

/**
 * The board with the courts' Q1 badges: every side player's 1st-quarter read against his opponent from the season's
 * stored box scores before the slate (lib/nba/quarter.js), and every play's record at tonight's position (positionEdgesOf
 * below). The board stands as built when the results or the nights cannot be read.
 */
let q1Memo = null;              // { sig, book }: the book for the slate date and the stored results it was read off
const q1Boards = new WeakMap(); // the built board's games → { book, games }
export async function boardFor(slate, opts) {
  const board = await store.boardFor(slate, opts);
  queueExperimentLog(slate, board);
  queueClvLog(slate, board);
  return positionEdgesOf(slate, await q1ReadsOf(slate, board));
}
async function q1ReadsOf(slate, board) {
  try {
    const season = seasonOfDate(slate.date);
    const dates = (await datesWithData()).filter((d) => d < slate.date && seasonOfDate(d) === season);
    const results = await seasonResults(dates);
    const sig = `${slate.date}|${results.map((r) => `${r.id}:${r.storedAt || ''}`).join(',')}`;
    if (!q1Memo || q1Memo.sig !== sig) q1Memo = { sig, book: q1Book(results, { through: slate.date }) };
    const { book } = q1Memo;
    if (!Object.keys(book.teams).length && !Object.keys(book.players).length) return board;
    // The same built games and book give back the same decorated games. Keyed on `board.games`, which the board's own
    // memo keeps: the board object itself is new on every call (the shared boardFor spreads the night's extras over it).
    const hit = q1Boards.get(board.games);
    if (hit && hit.book === book) return { ...board, games: hit.games };
    const out = withQ1Reads(board, book);
    if (board.games) q1Boards.set(board.games, { book, games: out.games });
    return out;
  } catch (err) {
    console.warn('[nba] the Q1 reads could not be built:', err.message);
    return board;
  }
}

/**
 * The "at SF edge" flag on every play his record at tonight's position holds it for (`posEdge`, lib/nba/position-edge.js;
 * Vincent, 2026-12-16: "I need to see directly if a certain player performed well on that position"): the season's stored
 * nights before the slate (`nightPositionsFor`, six at a time, each past night kept) and his logs in the slate's pull. The same games and nights give
 * back the same decorated games (`posBoards`, keyed like the Q1 reads' on the games the step before returned).
 */
const posBoards = new WeakMap();   // the games → { nights, games }
async function positionEdgesOf(slate, board) {
  if (!board?.games?.length) return board;
  try {
    const season = seasonOfDate(slate.date);
    const dates = (await datesWithData()).filter((d) => d < slate.date && seasonOfDate(d) === season);
    const nights = await mapLimit(dates, 6, (d) => nightPositionsFor(d).catch(() => null));
    const hit = posBoards.get(board.games);
    if (hit && hit.nights.length === nights.length && hit.nights.every((n, i) => n === nights[i])) return { ...board, games: hit.games };
    const files = Object.fromEntries(dates.map((d, i) => [d, nights[i]]).filter(([, f]) => f));
    const pf = await store.pfFor(slate);
    const logs = Object.fromEntries((pf?.data?.players || []).filter((x) => x?.key && x.games?.length).map((x) => [x.key, x.games]));
    const out = withPositionEdges(board, { logs, files });
    posBoards.set(board.games, { nights, games: out.games });
    return out;
  } catch (err) {
    console.warn('[nba] the position records could not be built:', err.message);
    return board;
  }
}

/**
 * The experiments' pre-game log (lib/picks/experiments.js; the flags in lib/model-flags.js): each game's reads of both
 * versions as the newest board stood before its tip, at experiments/nba/<date>.json (outside nba/<date>, so a write does not
 * stale the night's reads). Written after every PropFinder pull (the refresh route) and, at most every
 * EXPERIMENT_LOG_GAP_MS a night, when a board is built for a page (a scratch or a lineup read close to the tip).
 */
export const experimentsPath = (date) => `experiments/nba/${date}.json`;
const EXPERIMENT_LOG_GAP_MS = 10 * 60 * 1000;
const experimentLogAt = new Map();   // date → when the last page board was logged
const experimentLogQueue = new Map(); // date → the write on its way (one at a time a night)
const experimentModes = () => { const f = modelFlags(); return { vacatedMinutesHalf: f.nbaVacatedMinutesHalf, praFromParts: f.nbaPraFromParts }; };

export async function logExperiments(slate, { board = null } = {}) {
  const modes = experimentModes();
  if (modes.vacatedMinutesHalf === 'off' && modes.praFromParts === 'off') return { skipped: 'both flags off' };
  const run = async () => {
    const b = board || await store.boardFor(slate, { refresh: false });
    if (!(b?.games || []).some((g) => !started(g))) return { logged: 0, skipped: 'every game has started' };
    const prev = await readJson(experimentsPath(slate.date));
    const { log, logged, frozen, late } = mergeLog(prev, { ...b, date: slate.date }, { modes, pullAt: b.sources?.propfinder?.at ?? null });
    if (logged) await writeJson(experimentsPath(slate.date), log);
    return { logged, frozen, late };
  };
  const prior = experimentLogQueue.get(slate.date) || Promise.resolve();
  const next = prior.catch(() => {}).then(run);
  experimentLogQueue.set(slate.date, next);
  try { return await next; } finally { if (experimentLogQueue.get(slate.date) === next) experimentLogQueue.delete(slate.date); }
}

function queueExperimentLog(slate, board) {
  if (!slate?.date || slate.date < todayET()) return;
  const last = experimentLogAt.get(slate.date) || 0;
  if (Date.now() - last < EXPERIMENT_LOG_GAP_MS) return;
  experimentLogAt.set(slate.date, Date.now());
  for (const d of experimentLogAt.keys()) if (d < todayET()) experimentLogAt.delete(d);
  logExperiments(slate, { board }).catch((err) => console.warn('[nba] experiments log failed:', err.message));
}

/**
 * The closing-line log (lib/picks/clv.js; Vincent, 2026-12-14: "find ways to beat the books"): each game's main lines the
 * market read prices, as first read and as last read before the tip, and the best bets on them with the price they first
 * showed at, at clv/nba/<date>.json (outside nba/<date>, so a write does not stale the night's reads). Written after every
 * PropFinder pull (the refresh route) and, at most every CLV_LOG_GAP_MS a night, when a board is built for a page, so the
 * last read before a tip is as late as the pulls allow. The cocktail without a market read logs nothing.
 */
export const clvPath = (date) => `clv/nba/${date}.json`;
const CLV_LOG_GAP_MS = 10 * 60 * 1000;
const clvLogAt = new Map();    // date → when the last page board was logged
const clvLogQueue = new Map(); // date → the write on its way (one at a time a night)

export async function logClv(slate, { board = null } = {}) {
  if (!COCKTAIL.marketRead) return { skipped: 'no market read' };
  const run = async () => {
    const b = board || await store.boardFor(slate, { refresh: false });
    if (!(b?.games || []).some((g) => !started(g))) return { logged: 0, skipped: 'every game has started' };
    const prev = await readJson(clvPath(slate.date));
    const { log, logged, frozen, late, rows } = mergeClvLog(prev, { ...b, date: slate.date }, { pullAt: b.sources?.propfinder?.at ?? null });
    if (logged) await writeJson(clvPath(slate.date), log);
    return { logged, frozen, late, rows };
  };
  const prior = clvLogQueue.get(slate.date) || Promise.resolve();
  const next = prior.catch(() => {}).then(run);
  clvLogQueue.set(slate.date, next);
  try { return await next; } finally { if (clvLogQueue.get(slate.date) === next) clvLogQueue.delete(slate.date); }
}

function queueClvLog(slate, board) {
  if (!slate?.date || slate.date < todayET()) return;
  const last = clvLogAt.get(slate.date) || 0;
  if (Date.now() - last < CLV_LOG_GAP_MS) return;
  clvLogAt.set(slate.date, Date.now());
  for (const d of clvLogAt.keys()) if (d < todayET()) clvLogAt.delete(d);
  logClv(slate, { board }).catch((err) => console.warn('[nba] closing-line log failed:', err.message));
}

/** The closing-line log over [from, to] graded against the stored box scores (lib/picks/clv.js gradeClv). */
export async function clvReport({ from, to }) {
  const dates = (await datesWithData()).filter((d) => d >= from && d <= to);
  const entries = [];
  const logged = { nights: 0, games: 0, rows: 0 };
  for (const date of dates) {
    const log = await readJson(clvPath(date));
    if (!log?.games) continue;
    logged.nights++;
    for (const [gameId, g] of Object.entries(log.games)) {
      const rows = Object.values(g.rows || {});
      logged.games++; logged.rows += rows.length;
      const result = await readJson(store.P.result({ date }, gameId));
      for (const row of rows) {
        // His figure for the market: undefined before the box score is in, null when he did not play.
        const line = result ? actualFor(result, row) : undefined;
        const actual = line === undefined ? undefined : line && line.played !== false ? statOf(line, row.market) ?? undefined : null;
        entries.push({ date, game: gameId, row, actual });
      }
    }
  }
  return { from, to, builtAt: new Date().toISOString(), trust: COCKTAIL.marketRead?.trust || null, logged, ...gradeClv(entries) };
}

/** The experiments' log over [from, to] graded against the stored box scores (lib/picks/experiments.js gradeExperiments). */
export async function experimentsReport({ from, to }) {
  const dates = (await datesWithData()).filter((d) => d >= from && d <= to);
  const entries = [];
  const logged = { nights: 0, games: 0, rows: 0 };
  for (const date of dates) {
    const log = await readJson(experimentsPath(date));
    if (!log?.games) continue;
    logged.nights++;
    for (const [gameId, g] of Object.entries(log.games)) {
      logged.games++; logged.rows += (g.rows || []).length;
      const result = await readJson(store.P.result({ date }, gameId));
      if (!result) continue;
      for (const row of g.rows || []) entries.push({ date, game: gameId, row, line: actualFor(result, row) ?? null });
    }
  }
  return { from, to, builtAt: new Date().toISOString(), modes: experimentModes(), logged, ...gradeExperiments(entries) };
}

export const MAX_BACKFILL = 12;

/**
 * The stored results of a season's nights (the first-basket record, the card's games against the opponent), in date
 * order. The nights are read a few at a time and each night's games together (one after the other they were some 150
 * reads and seconds of waiting, 2026-11-05). A past night whose games are all final and stored no longer changes, so
 * it is kept (NIGHT_TTL_MS) until a write under its date (the first-basket backfill rewriting a result) drops it; the
 * array is the same while every night is, so what is read off it can be kept on it.
 */
const NIGHT_TTL_MS = 6 * 60 * 60 * 1000;
const nightMemo = new Map();   // date → { at, rev, value }
let seasonMemo = null;         // { key, nights, value }

/**
 * The games of a stored schedule that count in the season's reads: not the preseason's (ESPN's season type 1; the
 * logs leave PRE rows out too), and not one that will never be final on its date (postponed or cancelled: ESPN keeps
 * the event there as state 'post', not completed, detail "Postponed"; schedules stored before parseScoreboard
 * dropped them still hold some).
 */
const OFF_RE = /postpon|cancel/i;
const countedGames = (schedule) => (schedule?.games || []).filter((g) => !g.preseason && (g.final || !(g.state === 'post' || OFF_RE.test(g.detail || ''))));

async function resultsOfNight(date) {
  const rev = pathRevision(`nba/${date}`);
  const hit = nightMemo.get(date);
  if (hit && hit.rev === rev && Date.now() - hit.at < NIGHT_TTL_MS) return hit.value;
  const sched = await readJson(store.P.schedule({ date }));
  const games = countedGames(sched);
  const finals = games.filter((x) => x.final);
  const read = await Promise.all(finals.map((g) => readJson(store.P.result({ date }, g.id))));
  const value = read.filter(Boolean).map((r) => ({ date, ...r }));
  // A stored night with nothing to count (an off day, a preseason night) is kept too, so the season's array holds.
  if (date < todayET() && sched && finals.length === games.length && value.length === finals.length) nightMemo.set(date, { at: Date.now(), rev, value });
  return value;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]); }
  }));
  return out;
}

async function seasonResults(dates) {
  const nights = await mapLimit(dates, 6, resultsOfNight);
  const key = dates.join(',');
  if (seasonMemo && seasonMemo.key === key && seasonMemo.nights.every((n, i) => n === nights[i])) return seasonMemo.value;
  const value = nights.flat();
  seasonMemo = { key, nights, value };
  return value;
}

/**
 * The night's first-basket board (lib/nba/firstbasket.js): the season's stored results make the
 * record (tips, first baskets, first shots, starts), the slate's pull (through the injury overrides)
 * the starters and the prices. A stored result without an `opening` (stored before the opening
 * plays were parsed, or fetched before the plays were posted) is read from ESPN again, `backfill`
 * at a time, so the record fills over a few loads; `missing` says how many remain.
 */
export async function firstBasketFor(slate, { backfill = MAX_BACKFILL } = {}) {
  const season = seasonOfDate(slate.date);
  const dates = (await datesWithData()).filter((d) => d <= slate.date && seasonOfDate(d) === season);
  let results = await seasonResults(dates);
  // Stored before the opening plays or the 1st-quarter lines were parsed (the courts' Q1 badges read the latter).
  const missing = results.filter((r) => r.final && (!r.opening || (r.players || []).some((p) => p.played !== false && Number(p.min) > 0 && p.q1Pts == null)));
  let refetched = 0; let marked = 0; const errors = [];
  // The ones ESPN had no plays for last time go last, so they do not hold up the rest a call at a time.
  missing.sort((a, b) => (a.openingMissing ? 1 : 0) - (b.openingMissing ? 1 : 0));
  for (const r of missing.slice(0, Math.max(0, backfill))) {
    try {
      const again = await fetchSummary(r.id);
      if (again?.final && again.players?.length && again.opening) { await writeJson(store.P.result({ date: r.date }, r.id), { ...again, storedAt: new Date().toISOString(), openingAt: new Date().toISOString() }); refetched++; }
      // No plays at ESPN (a final box score included): marked once, an opening already on record kept. `date` is the night's own key, not the file's.
      else if (again && !again.opening && !r.openingMissing) { const { date: _d, ...stored } = r; await writeJson(store.P.result({ date: r.date }, r.id), { ...stored, opening: r.opening ?? null, openingAt: new Date().toISOString(), openingMissing: true }); marked++; }
    } catch (err) { errors.push(`${r.id}: ${err.message}`); }
  }
  if (refetched || marked) results = await seasonResults(dates);   // the writes dropped the nights they touched
  // As the list stood that morning: the nights before the slate, never its own games (gradeFirstBasketNight's rule).
  const record = firstBasketRecord(results.filter((r) => r.date < slate.date));
  const [schedule, pf] = await Promise.all([readJson(store.P.schedule(slate)), store.pfFor(slate)]);
  const games = schedule?.games || [];
  const todays = await store.loadResults(slate, games);
  const board = buildFirstBasketBoard({ slate, games, pf, results: todays, record });
  return { ...board, season, slates: dates.length, missing: Math.max(0, missing.length - refetched), refetched, errors };
}

// ── The first-basket picks' season record (lib/picks/first-results.js; Vincent, 2026-11-14) ─────────────────────────
/** Nights graded a load at most: a night reads its pull and its box scores once, then its graded file. */
export const FIRST_RESULTS_BACKFILL = 8;
export const firstBasketResultsPath = (date) => `nba/${date}/first-basket-results.json`;

/**
 * One night graded as a reader had it that morning: the record (tips, first shots, first baskets, starts) from the
 * season's results BEFORE the date, the starters and their attempts from the date's own pull, then each game's list
 * against who scored the first basket. Null while the night is not whole (a game not final, or without its opening);
 * `slateGames: 0` for a stored night with nothing to grade (`countedGames`).
 * `seasonSoFar` = the season's stored results through the date. A pull taken after the night's first tip is marked
 * `latePull` (its game logs may hold the night itself).
 */
export async function gradeFirstBasketNight(date, seasonSoFar) {
  const slate = { date };
  const schedule = await readJson(store.P.schedule(slate));
  const games = countedGames(schedule);
  if (!schedule || !games.every((g) => g.final)) return null;
  // A stored night with no game to grade (an off day, the preseason, every game postponed): whole, and empty.
  if (!games.length) return { version: FIRST_RESULTS_VERSION, date, builtAt: new Date().toISOString(), slateGames: 0, games: [] };
  const pf = await store.pfFor(slate);
  const todays = await store.loadResults(slate, games);
  const played = games.filter((g) => todays?.[g.id]?.final);
  if (played.length < games.length || played.some((g) => todays[g.id].opening === undefined || (todays[g.id].opening === null && !todays[g.id].openingMissing))) return null;
  const record = firstBasketRecord((seasonSoFar || []).filter((r) => r.date < date));
  const board = buildFirstBasketBoard({ slate, games, pf, results: todays, record });
  const entries = board.games.map((g) => gradeFirst({
    id: g.id, date, game: `${g.away} @ ${g.home}`, candidates: g.candidates,
    scorer: g.actual?.firstBasket?.name ? { name: g.actual.firstBasket.name, team: g.actual.firstBasket.team || null } : null,
  })).filter(Boolean);
  const firstTip = games.map((g) => g.date).filter(Boolean).sort()[0] || null;
  return { version: FIRST_RESULTS_VERSION, date, builtAt: new Date().toISOString(), slateGames: games.length, pulledAt: pf?.at || null, latePull: !!(pf?.at && firstTip && pf.at > firstTip), noPull: !pf, recordGames: record.games || 0, games: entries };
}

/**
 * The season's record of the First basket tab's picks: every night before `today` graded once and stored
 * (`firstBasketResultsPath`), `backfill` nights a load, the rest counted in `missing`.
 */
export async function firstBasketResults(today = todayET(), { backfill = FIRST_RESULTS_BACKFILL } = {}) {
  const season = seasonOfDate(today);
  const dates = (await datesWithData()).filter((d) => d < today && seasonOfDate(d) === season);
  const stored = await mapLimit(dates, 6, (d) => readJson(firstBasketResultsPath(d)).catch(() => null));
  const nights = []; const todo = [];
  dates.forEach((d, i) => (firstNightUsable(stored[i]) ? nights.push(stored[i]) : todo.push(d)));
  const errors = []; let built = 0; let waiting = 0; let empty = 0;
  if (todo.length && backfill > 0) {
    const results = await seasonResults(dates);
    for (const d of todo) {
      if (built >= backfill) break;
      try {
        const night = await gradeFirstBasketNight(d, results);
        if (!night) { waiting += 1; continue; }          // not whole yet (an opening still to be read): the tab's own load fills those
        // Nothing to grade that day: not stored (a game day ESPN once listed empty would be frozen), not "still to grade".
        if (!night.slateGames) { empty += 1; continue; }
        await writeJson(firstBasketResultsPath(d), night);
        nights.push(night); built += 1;
      } catch (err) { errors.push(`${d}: ${err?.message || err}`); }
    }
  }
  const payload = firstResultsPayload({ what: 'first basket', season, nights, missing: Math.max(0, todo.length - built - empty), errors });
  return { ...payload, built, waiting, latePulls: nights.filter((n) => n.latePull).length, noPull: nights.filter((n) => n.noPull).length };
}

/** The fields of a game row the audits read (the opportunity figures beside the box score). */
const LOG_FIELDS = ['date', 'day', 'gameId', 'season', 'type', 'home', 'opp', 'min', 'pts', 'reb', 'ast', 'tpm', 'tpa', 'fga', 'fgm', 'fta', 'oreb', 'usg', 'rebCh', 'potAst', 'passes', 'contestedReb', 'deferredReb', 'starter'];
/**
 * A team's game logs as the board reads them, off the night's pull (`?part=logs&team=ABBR` on /api/nba/propfinder): every
 * player of the team, priced or not, his rows cut to LOG_FIELDS. For the audits (tools/audit/nba_chances.py: Vincent,
 * 2026-12-07, "what about potential rebounds, potential assists"): the extra's `logs` cover the unpriced players alone.
 */
export async function teamLogsFor(slate, team) {
  const pf = await store.pfFor(slate);
  if (!pf?.data?.players) return null;
  const abbr = String(team || '').toUpperCase();
  const players = pf.data.players.filter((p) => p.team === abbr).map((p) => ({
    id: p.id ?? null, name: p.name, key: p.key, team: p.team, pos: p.pos ?? null,
    logs: (p.games || []).map((g) => Object.fromEntries(LOG_FIELDS.filter((f) => g[f] !== undefined).map((f) => [f, g[f]]))),
  }));
  return { at: pf.pulledAt || pf.at || null, team: abbr, players };
}
