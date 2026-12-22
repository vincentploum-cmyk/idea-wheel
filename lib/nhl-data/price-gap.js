// The price-gap tracker's store side (price-gap-pure.js, price-gap-grade.js): the light odds pull, the night's log at
// clv/nhl/<date>.json and the record. The pull calls GET /NHL/odds alone: `pullPropfinder` rebuilds the model's inputs and
// is never run from here. The same answer gives the pages their fresh prices (live-prices.js). Two writes a pull, back to
// back at its end (a write drops every page's memo), none when a look does not pull.
import { readJson, writeJson, listNames } from '../nhl-store';
import { pfGetJson, bookOddsPath, propfinderConfigured } from './propfinder-api';
import { fetchSchedule } from './api';
import { loadPlayers } from './rosters';
import { skaterPropsPath } from './skater-props';
import { goaliePropsPath } from './goalie-props';
import { boardItem, livePricesPath, mergeLivePrices } from './live-prices';
import { positionsPath } from './positions';
import { rotowirePath } from './rotowire';
import { gamesPath } from './ingest';
import { buildPatterns } from './patterns';
import { buildShuffle } from './picks';
import { chanceAtHeight, markOf } from './edge-pure';
import { normName } from './model-key';
import { todayET, DATE_RE } from './util';
import { GAP_RULES, GAP_BOOKS, GAP_MARKETS, gapLogPath, emptyLog, slimItem, quotesOf, matchQuotes, mergeGapLog, patternRead, pullDecision, failedHealth, rowOfFlag, americanOf, isOpen } from './price-gap-pure';
import { gradeNight, gapReport } from './price-gap-grade';

// ── The log ─────────────────────────────────────────────────────────────────────────────────────────────────────

// What this process wrote is the truth for it: storage can hand back the copy from before a write for a while
// (docs/claude/scheduler.md), and a pull merged into that copy would lose the one before it. The newest night alone.
const written = (globalThis.__nhlGapLog ||= { date: null, log: null });

/** A night's log, or null when none is stored. Throws when storage cannot be read: an outage is never an empty night. */
export async function loadGapLog(date) {
  const stored = await readJson(gapLogPath(date), { keep: false });
  const mine = written.date === date ? written.log : null;
  return mine && !(stored?.updatedAt > mine.updatedAt) ? mine : stored;
}
async function saveGapLog(date, log) {
  await writeJson(gapLogPath(date), log, { gzip: true });
  written.date = date; written.log = log;
}

const tails = new Map();
/** One pull of a date at a time, start to end: the second reads what the first wrote. */
function queued(date, fn) {
  const run = (tails.get(date) || Promise.resolve()).then(fn);
  const tail = run.then(() => {}, () => {});
  tails.set(date, tail);
  tail.then(() => { if (tails.get(date) === tail) tails.delete(date); });
  return run;
}

// ── The pull ────────────────────────────────────────────────────────────────────────────────────────────────────

const BOOKS_A_CALL = 3;   // about 8–12 MB an answer; the 17 books at once are 45

/** Every price of the tracker's books on the three markets: { items, seen: { book: prices }, board (the items the pages' prices are read from) }. A refused call fails the pull. */
export async function fetchGapItems({ get = pfGetJson, books = GAP_BOOKS } = {}) {
  const items = []; const seen = {}; const board = [];
  for (let i = 0; i < books.length; i += BOOKS_A_CALL) {
    const got = await get(bookOddsPath(books.slice(i, i + BOOKS_A_CALL)));
    if (!Array.isArray(got)) throw new Error('PropFinder answered no list of prices');
    for (const o of got) { const b = boardItem(o); if (b) board.push(b); const x = slimItem(o); if (x) { items.push(x); seen[x.book] = (seen[x.book] || 0) + 1; } }
  }
  if (!items.length) throw new Error('PropFinder answered no player price');
  return { items, seen, board };
}

/** What the stored lineups say of a player now: a skater's place in the lineup, a goalie's start. */
export function statusReader(snapshot, rotowire) {
  return (q) => {
    if (q.market === 'saves') {
      const g = rotowire?.teams?.[q.team]?.goalie;
      if (!g?.name) return 'starter not named';
      const [a, b] = [normName(g.name), normName(q.name)];
      // RotoWire shortens some first names ("A. Vasilevskiy").
      const same = a === b || (a[0] === b[0] && a.split(' ').at(-1) === b.split(' ').at(-1));
      return same ? `${g.status || 'named'} starter` : 'another goalie named';
    }
    const side = snapshot?.games?.[q.gameId]?.teams?.[q.team];
    const listed = Object.values(side?.players || {});   // the snapshot keys them by name
    if (!listed.length) return 'no lineup yet';
    return listed.some((p) => String(p.id) === String(q.id)) ? 'in the lineup' : 'not in the lineup';
  };
}

/** The patterns' pills and the board's rows by player, as the pages build them; a build that fails leaves its half empty and says so. */
async function modelReads(date) {
  const [pat, board] = await Promise.allSettled([buildPatterns(date), buildShuffle(date)]);
  for (const r of [pat, board]) if (r.status === 'rejected') console.error('[price-gap] a model read failed:', r.reason);
  const pills = new Map(); const rows = new Map();
  if (pat.status === 'fulfilled') for (const g of pat.value.games || []) for (const s of g.sides) for (const p of s.skaters) pills.set(String(p.id), p.pills);
  if (board.status === 'fulfilled') for (const g of board.value.games || []) for (const s of g.skaters) rows.set(String(s.id), { ...s.chances, lamS: s.lamS, lamG: s.lamG });
  const fits = board.status === 'fulfilled' ? board.value.calibration?.fits || null : null;
  return {
    pillsOf: (id) => pills.get(String(id)) || null,
    boardOf: (row) => { const proj = rows.get(String(row.id)); const stat = row.market === 'goal' ? 'g' : 'sog'; return proj ? chanceAtHeight(proj, stat, markOf(row.line), fits?.[stat] || null) : null; },
    builtThrough: pat.status === 'fulfilled' ? pat.value.rules?.builtThrough || null : null,
    why: pat.status === 'rejected' ? 'the patterns could not be read' : null,
  };
}

/**
 * One look at the odds (the scheduler's watch, every 10 minutes): decides whether to pull (`pullDecision`), pulls, and
 * writes the night's log once. { ok, pulled, … }. A failed pull is stored with its error and backs off; it is not tried again here.
 */
export function pullGaps(date, { now = () => Date.now(), get = pfGetJson } = {}) {
  return queued(date, async () => {
    if (date !== todayET(new Date(now()))) return { ok: true, pulled: false, why: 'the odds route lists today’s games alone' };
    if (!propfinderConfigured()) return { ok: false, pulled: false, why: 'PropFinder credentials are not configured' };
    const schedule = await fetchSchedule(date);
    const prev = await loadGapLog(date);
    const look = pullDecision({ schedule, health: prev?.health, now: now() });
    if (!look.pull) return { ok: true, pulled: false, why: look.why };
    let got;
    try { got = await fetchGapItems({ get }); }
    catch (err) {
      const log = prev || emptyLog(date);
      const health = failedHealth(log.health, { now: now(), error: err?.message || err, status: err?.status ?? null });
      await saveGapLog(date, { ...log, updatedAt: health.lastTry, health });
      return { ok: false, pulled: false, error: health.error, backoffUntil: health.backoffUntil };
    }
    const [skaters, goalies, ref, snapshot, rotowire] = await Promise.all([
      readJson(skaterPropsPath(date)), readJson(goaliePropsPath(date)), loadPlayers(), readJson(positionsPath(date)), readJson(rotowirePath(date)),
    ]);
    const known = [...(skaters?.skaters || []), ...(goalies?.goalies || []).map((g) => ({ ...g, pos: 'G' }))];
    const m = matchQuotes(quotesOf(got.items), { schedule, known, players: ref.players });
    // The clock after the answers are in: a game that started meanwhile is closed.
    const at = now();
    const { log, opened, flagged, held, frozen } = mergeGapLog(prev, m.quotes, { now: at, date, schedule, seen: got.seen, statusOf: statusReader(snapshot, rotowire) });
    const toRead = opened.filter((k) => log.rows[k].market !== 'saves' && log.rows[k].type === 'two');
    if (toRead.length) {
      const reads = await modelReads(date);
      for (const k of toRead) { const row = log.rows[k]; log.rows[k] = { ...row, pat: patternRead(row, { pills: reads.pillsOf(row.id), builtThrough: reads.builtThrough, board: reads.boardOf(row), why: reads.why }) }; }
    }
    const iso = new Date(at).toISOString();
    log.health = { ...log.health, pulls: (log.health.pulls || 0) + 1, lastTry: iso, lastOk: iso, backoffUntil: null, books: got.seen, unmatched: m.unmatched, otherGame: m.otherGame };
    await saveGapLog(date, log);
    // The pages' prices: a failure here costs the log nothing, and the pages keep the prices they had.
    let prices = true;
    try { await writeJson(livePricesPath(date), mergeLivePrices(await readJson(livePricesPath(date)), got.board, m.quotes, { now: at, date, schedule, known })); }
    catch (err) { prices = false; console.error('[price-gap] the pages’ prices were not stored:', err); }
    return { ok: true, pulled: true, pagePrices: prices, why: look.why, prices: got.items.length, books: Object.keys(got.seen).length, matched: m.quotes.length, unmatched: m.unmatched.length, opened: opened.length, flagged, held, frozen };
  });
}

// ── The page ────────────────────────────────────────────────────────────────────────────────────────────────────

const PREFERRED = /fan\s*duel/i;   // the book Vincent uses
const side = (p, s) => (p == null ? null : s === 'under' ? Math.round((1 - p) * 1000) / 1000 : p);

/** A night's flags on games still to start, the page's rows: FanDuel's first, then the ones the most books stand behind, then by value. */
export function openFlags(log, { now = Date.now(), schedule = null } = {}) {
  const out = [];
  // The schedule as it stands now when it could be read (a game moved or postponed since the last pull), else the log's own start.
  const current = new Map((schedule || []).map((g) => [String(g.id), g]));
  for (const f of log?.flags || []) {
    const row = rowOfFlag(log, f); const g = log.games[f.game];
    if (!f.lead || !row || !isOpen(current.get(String(f.game)) || { startTimeUTC: g?.start }, now)) continue;
    const seen = row.last.at === log.health.lastOk ? row.last.books[f.book]?.[f.side === 'over' ? 0 : 1] ?? null : null;
    const longer = (a, b) => (a > 0 ? 1 + a / 100 : 1 - 100 / a) >= (b > 0 ? 1 + b / 100 : 1 - 100 / b) - 1e-9;
    out.push({
      id: `${f.id}|${f.market}|${f.line}|${f.side}|${f.book}|${f.band}`, player: row.name, playerId: f.id, team: row.team, opp: row.opp, start: g.start, market: f.market, label: GAP_MARKETS[f.market], line: f.line, side: f.side,
      book: f.book, price: f.price, band: f.band, kind: f.kind, n: f.n, fair: f.fair ?? null, fairPrice: f.kind === 'two' ? americanOf(f.fair) : null, ev: f.ev ?? null, over: f.over ?? null,
      at: f.at, now: seen, still: seen != null && longer(seen, f.price), looked: log.health.lastOk > f.at, held: f.held, status: f.status,
      pattern: side(row.pat?.p ?? null, f.side), patternWhy: row.pat?.p == null ? row.pat?.why || null : null, filled: !!row.pat?.filled,
    });
  }
  return out.sort((a, b) => PREFERRED.test(b.book) - PREFERRED.test(a.book) || b.n - a.n || (b.ev ?? b.over) - (a.ev ?? a.over));
}

const graded = new Map();   // date → { key, night }: a night's grade while its log and box scores stand
async function gradedNight(date) {
  const [log, games] = [await loadGapLog(date), await readJson(gamesPath(date), { keep: false })];
  if (!log) return null;
  const key = `${log.updatedAt}|${games?.fetchedAt || ''}|${games?.games?.length || 0}`;
  const hit = graded.get(date);
  if (hit?.key === key) return hit.night;
  const night = gradeNight(log, Object.fromEntries((games?.games || []).map((g) => [g.id, g])));
  graded.set(date, { key, night });
  return night;
}

/** The page's payload: today's flags, the record over [from, to] and the data's health. Throws when the store cannot be read. */
export async function priceGapPage({ from = GAP_RULES.from, to = null, now = Date.now() } = {}) {
  const today = todayET(new Date(now)); const last = to || today;
  const [log, schedule] = await Promise.all([loadGapLog(today), fetchSchedule(today, { quick: true }).catch(() => null)]);
  const dates = (await listNames('clv/nhl')).map((n) => n.replace(/\.json$/, '')).filter((d) => DATE_RE.test(d) && d >= from && d <= last).sort();
  const nights = [];
  for (let i = 0; i < dates.length; i += 4) nights.push(...await Promise.all(dates.slice(i, i + 4).map(gradedNight)));
  const h = log?.health || null;
  const rows = openFlags(log, { now, schedule });
  return {
    date: today, from, to: last, builtAt: new Date(now).toISOString(),
    tonight: { logged: !!h?.lastOk, games: schedule ? schedule.length : null, toStart: schedule ? schedule.filter((g) => isOpen(g, now)).length : null, gaps: rows.filter((r) => r.band === 'gap'), others: rows.filter((r) => r.band !== 'gap') },
    report: gapReport(nights.filter(Boolean)),
    health: h ? { lastOk: h.lastOk, lastTry: h.lastTry, pulls: h.pulls, books: h.books, asked: GAP_BOOKS.length, unmatched: h.unmatched, error: h.error, errorAt: h.errorAt, backoffUntil: h.backoffUntil } : null,
  };
}
