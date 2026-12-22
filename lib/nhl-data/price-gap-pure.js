// The NHL price-gap tracker (Vincent, 2026-12-22): is one book's price better than the others' fair price, does it still
// beat the market at puck drop, and does it pay? A measuring tool: it moves no model, pick, pill or calibration.
//   1. `quotesOf`    PropFinder's odds items → per player, market and line, each book's two prices.
//   2. `fairOf`      the fair chance of the over: the median of the other books' no-margin chances, the tested book out.
//   3. `flagsOf`     each price against it, in the bands of GAP_RULES.
//   4. `mergeGapLog` the night's log: a line's first read, its last before the puck drops, every flag at its first price.
//   5. `pullDecision` when the light odds pull runs.
// The rules of the log are the NBA's closing-line log's (lib/picks/clv.js: first read, last read, frozen at the start,
// `laterRead`). Grading and the verdicts: price-gap-grade.js. The store: price-gap.js. Pure: no fetch, no store.
import { parseOdds, parseNumber } from '../nfl/odds';
import { saneQuotes, isNoBetBook, isStaleBook } from '../picks/prices';
import { noVigOf } from '../picks/mispriced';
import { decimalOf } from './edge-pure';
import { isDfsBook } from './prop-lines';
import { isSogItem, isGoalItem } from './skater-props';
import { isSavesItem } from './goalie-props';
import { normName } from './model-key';

const deepFreeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v); return Object.freeze(o); };

/**
 * Every cut and every bar, fixed before the first live night (2026-12-26, the first slate after this was written).
 * Changing one starts a new `version` with its own `from`; versions are never pooled. Not tuned on the results.
 */
export const GAP_RULES = deepFreeze({
  version: 1,
  from: '2026-12-26',
  minOthers: 3,                                  // other books pricing both sides, or no fair price
  watch: 0.02, gap: 0.03, check: 0.1,            // value against fair: 2% to under 3%, 3% to 10%, over 10%
  outlier: 0.1,                                  // a one-sided goal price paying 10% more than the others' median price
  closeWithinMin: 45,                            // the last read counts as the close inside this window before the start
  verdict: { flags: 100, nights: 14, held: 0.5 },
  patterns: { rows: 600, nights: 21, trainNights: 5, trainRows: 100 },
  few: 30,
});

/** The books read: one name per operator (docs/audits/2026-12-22-nhl-price-gap-probe.md). PF_BOOKS, the model's, is another list. */
export const GAP_BOOKS = Object.freeze(['draftkings', 'fanduel', 'betmgm', 'caesars', 'fanatics', 'betparx', 'thescore', 'hardrock', 'betway', 'betano', 'bovada', 'pinnacle', 'fliff', 'prophetx', 'novig', 'kalshi', 'polymarketusa']);
/** Names that repeat another book's prices to the cent: counted, they would fake a consensus and leave the tested book in its own. */
const COPY_BOOK = /^(courtside|onyx odds|borgata|bwin|william hill|bally bet|betjack|unibet|betrivers|sugarhouse|twinspires|four winds)$/i;
export const isCopyBook = (book) => !!book && COPY_BOOK.test(String(book).trim());

export const GAP_MARKETS = Object.freeze({ sog: 'Shots', goal: 'Anytime goal', saves: 'Saves' });
/** The Patterns mark a shots line asks for: over 2.5 is 3+. */
const PATTERN_MARK = { 2.5: 's3', 3.5: 's4', 4.5: 's5', 5.5: 's6' };
export const patternMarkOf = (market, line) => (market === 'sog' ? PATTERN_MARK[line] || null : market === 'goal' && line === 0.5 ? 'g1' : null);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r4 = (v) => (isNum(v) ? Math.round(v * 10000) / 10000 : null);
const MIN = 60 * 1000;

export function median(xs) {
  const s = xs.filter(isNum).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ── 1. The quotes ───────────────────────────────────────────────────────────────────────────────────────────────

const marketOf = (o) => (isSogItem(o) ? 'sog' : isGoalItem(o) ? 'goal' : isSavesItem(o) ? 'saves' : null);
const sideOf = (o) => { const s = String(o.selectionLine || '').toLowerCase(); return s === 'over' || s === 'yes' ? 'over' : s === 'under' || s === 'no' ? 'under' : null; };

/** One odds item cut to what is read, or null: a player's shots, anytime-goal or saves price at a sportsbook or exchange. */
export function slimItem(o) {
  if (!o || typeof o !== 'object' || o.playerId == null || !o.sportsbook) return null;
  const book = String(o.sportsbook);
  if (isDfsBook(book) || isStaleBook(book) || isCopyBook(book)) return null;
  const market = marketOf(o);
  if (!market) return null;
  const line = parseNumber(o.points) ?? (market === 'goal' ? 0.5 : null);
  if (line == null || (market === 'goal' && line !== 0.5)) return null;
  const side = sideOf(o); const price = parseOdds(o.price);
  if (!side || price == null) return null;
  return { pf: String(o.playerId), name: o.selection || null, game: o.gameId ?? null, market, line, side, book, price, main: !!o.isMain, quotedAt: o.lastUpdated || null };
}

/**
 * The slim items grouped per player, market and line: [{ pf, name, game, market, line, mains (books flagging it main),
 * books: { name: [over, under] }, quotedAt: { name: [over, under] } }]. A quote that is no price is out (`saneQuotes`); a
 * book's best price stands when it lists a side twice.
 */
export function quotesOf(items) {
  const by = new Map();
  for (const x of items || []) {
    if (!x) continue;
    const id = `${x.game}|${x.pf}|${x.market}|${x.line}`;
    let g = by.get(id);
    if (!g) by.set(id, (g = { pf: x.pf, name: x.name, game: x.game, market: x.market, line: x.line, main: new Set(), over: [], under: [] }));
    g[x.side].push(x);
    if (x.main) g.main.add(x.book);
  }
  const out = [];
  for (const g of by.values()) {
    const sane = saneQuotes(g.over, g.under);
    const books = {}; const quotedAt = {};
    [sane.over, sane.under].forEach((list, i) => {
      for (const x of list) {
        const had = books[x.book]?.[i];
        if (had != null && had >= x.price) continue;
        (books[x.book] ||= [null, null])[i] = x.price;
        (quotedAt[x.book] ||= [null, null])[i] = x.quotedAt;
      }
    });
    if (Object.keys(books).length) out.push({ pf: g.pf, name: g.name, game: g.game, market: g.market, line: g.line, mains: g.main.size, books, quotedAt });
  }
  return out;
}

// ── 2. The fair price ───────────────────────────────────────────────────────────────────────────────────────────

/** The fair chance of the over: the median of the no-margin chances of every book pricing both sides but `without`. { p, n }, `p` null under `minOthers`. */
export function fairOf(books, without = null, { minOthers = GAP_RULES.minOthers } = {}) {
  const ps = [];
  for (const [book, [o, u]] of Object.entries(books || {})) {
    if (book === without || isStaleBook(book) || isDfsBook(book) || isCopyBook(book)) continue;
    const p = noVigOf(o, u);
    if (p != null) ps.push(p);
  }
  return { p: ps.length >= minOthers ? r4(median(ps)) : null, n: ps.length };
}

/** The other books' median decimal price for the over alone, margin in (a one-sided goal line). { d, n }, `d` null under `minOthers`. */
export function rawMedianOf(books, without, { minOthers = GAP_RULES.minOthers } = {}) {
  const ds = [];
  for (const [book, [o]] of Object.entries(books || {})) if (book !== without) { const d = decimalOf(o); if (d != null) ds.push(d); }
  return { d: ds.length >= minOthers ? r4(median(ds)) : null, n: ds.length };
}

/** A chance as the American price that pays exactly fair. */
export function americanOf(p) {
  if (!isNum(p) || p <= 0 || p >= 1) return null;
  return p > 0.5 ? -Math.round((100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p);
}

export function bandOf(ev, rules = GAP_RULES) {
  if (!isNum(ev) || ev < rules.watch) return null;
  return ev < rules.gap ? 'watch' : ev <= rules.check ? 'gap' : 'check';
}

// ── 3. The flags ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One line's prices out of line with the other books: [{ side, book, price, band, kind, fair, n, ev, over }].
 *   kind 'two'  `fair` the chance of the side, `ev` = fair × decimal − 1.
 *   kind 'one'  an anytime goal without enough two-sided books: band 'outlier', `over` how much more it pays than the
 *               others' median price; no fair chance and no value, ever.
 * A book no bet can be placed at from the US is never the flagged one.
 */
export function flagsOf(quote, rules = GAP_RULES) {
  const out = [];
  for (const [book, prices] of Object.entries(quote.books)) {
    if (isNoBetBook(book)) continue;
    const fair = fairOf(quote.books, book, rules);
    if (fair.p == null) {
      const d = quote.market === 'goal' ? decimalOf(prices[0]) : null;
      const raw = d == null ? null : rawMedianOf(quote.books, book, rules);
      if (raw?.d != null && d / raw.d - 1 >= rules.outlier) out.push({ side: 'over', book, price: prices[0], band: 'outlier', kind: 'one', fair: null, n: raw.n, ev: null, over: r4(d / raw.d - 1) });
      continue;
    }
    for (const [i, side] of ['over', 'under'].entries()) {
      const d = decimalOf(prices[i]);
      if (d == null) continue;
      const p = side === 'over' ? fair.p : 1 - fair.p;
      const ev = r4(p * d - 1); const band = bandOf(ev, rules);
      if (band) out.push({ side, book, price: prices[i], band, kind: 'two', fair: r4(p), n: fair.n, ev, over: null });
    }
  }
  return out;
}

/** Whether a line can be compared at all: 'two' (a fair price for some book), 'one' (a goal's raw median), or null. */
export function comparable(quote, rules = GAP_RULES) {
  if (fairOf(quote.books, null, rules).p != null) return 'two';
  return quote.market === 'goal' && Object.values(quote.books).filter(([o]) => o != null).length > rules.minOthers ? 'one' : null;
}

/** A player's main line in one market: the one most books flag main, then the most two-sided books, the nearest a coin flip, the lower. */
export function mainLineOf(quotes) {
  const far = (q) => { const f = fairOf(q.books, null, { minOthers: 1 }).p; return f == null ? 1 : Math.abs(f - 0.5); };
  return [...quotes].sort((a, b) => b.mains - a.mains || fairOf(b.books).n - fairOf(a.books).n || far(a) - far(b) || a.line - b.line)[0]?.line ?? null;
}

// ── The games and the players ───────────────────────────────────────────────────────────────────────────────────

/** Not played as scheduled (the NHL's schedule state: postponed, cancelled, suspended). */
export const isPostponed = (g) => !!g?.scheduleState && g.scheduleState !== 'OK' && g.scheduleState !== 'TBD';
/** A game whose prices may still be read: not postponed, before its current start time, and not under way in the feed. */
export function isOpen(g, now) {
  const t = Date.parse(g?.startTimeUTC || '');
  return Number.isFinite(t) && t > now && !isPostponed(g) && (!g.state || g.state === 'FUT' || g.state === 'PRE');
}

/**
 * PropFinder's game and player ids tied to the NHL's. `quotes` carry PropFinder's; `schedule` the date's games; `known` its
 * players from the day's stored props ([{ pfId, name, team, pos }]); `players` the NHL's (id → { id, name, team, pos }).
 * A PropFinder game is the NHL game most of its known players' teams play in, when both teams are seen (another date's
 * game against another opponent never matches). A player is the one NHL player of that name on the two teams (his team
 * and position from the stored props telling namesakes apart), else the one with his surname and first initial there.
 * More than one, or none: unmatched and counted, never guessed.
 */
export function matchQuotes(quotes, { schedule, known = [], players }) {
  const byPf = new Map(known.filter((k) => k?.pfId != null).map((k) => [String(k.pfId), k]));
  const gameOfTeam = new Map((schedule || []).flatMap((g) => [[g.away, g], [g.home, g]]));
  const byTeam = {};
  for (const p of Object.values(players || {})) (byTeam[p.team] ||= []).push({ id: p.id, name: p.name, team: p.team, pos: p.pos, key: normName(p.name) });
  const everyone = Object.values(byTeam).flat();
  const nameTeams = new Map();
  for (const p of everyone) (nameTeams.get(p.key) || nameTeams.set(p.key, new Set()).get(p.key)).add(p.team);
  // The teams of a player for the game vote alone: the stored props', else the one team with that name.
  const teamOf = (q) => { const k = byPf.get(q.pf); if (k?.team) return k.team; const t = nameTeams.get(normName(q.name)); return t?.size === 1 ? [...t][0] : null; };
  const seenPlayer = new Set(); const votes = new Map();
  for (const q of quotes) {
    if (seenPlayer.has(`${q.game}|${q.pf}`)) continue;
    seenPlayer.add(`${q.game}|${q.pf}`);
    const t = teamOf(q);
    if (t) { const v = votes.get(q.game) || votes.set(q.game, {}).get(q.game); v[t] = (v[t] || 0) + 1; }
  }
  const games = new Map();
  for (const [pfGame, v] of votes) {
    const [a, b] = Object.entries(v).sort((x, y) => y[1] - x[1]).map(([t]) => t);
    const g = a && b ? gameOfTeam.get(a) : null;
    if (g && (g.away === b || g.home === b)) games.set(pfGame, g);
  }
  const ids = new Map(); const unmatched = new Map(); let otherGame = 0;
  const find = (q, g) => {
    const k = byPf.get(q.pf);
    const there = [...(byTeam[g.away] || []), ...(byTeam[g.home] || [])].filter((p) => (p.pos === 'G') === (q.market === 'saves') && (!k?.team || p.team === k.team));
    const key = normName(q.name || k?.name);
    let hit = there.filter((p) => p.key === key);
    if (hit.length > 1 && k?.pos) hit = hit.filter((p) => (p.pos === 'D') === (k.pos === 'D'));
    if (!hit.length) { const last = key.split(' ').slice(1).join(' '); hit = last ? there.filter((p) => p.key[0] === key[0] && p.key.split(' ').slice(1).join(' ') === last) : []; }
    return hit.length === 1 ? hit[0] : null;
  };
  const out = [];
  for (const q of quotes) {
    const g = games.get(q.game);
    if (!g) { otherGame += 1; continue; }
    const id = `${q.game}|${q.pf}`;
    if (!ids.has(id)) ids.set(id, find(q, g));
    const p = ids.get(id);
    if (!p) { unmatched.set(id, q.name || q.pf); continue; }
    out.push({ ...q, gameId: g.id, id: p.id, name: p.name, team: p.team, opp: g.away === p.team ? g.home : g.away });
  }
  return { quotes: out, unmatched: [...new Set(unmatched.values())].sort(), otherGame, games: games.size };
}

// ── 4. The night's log ──────────────────────────────────────────────────────────────────────────────────────────

export const gapLogPath = (date) => `clv/nhl/${date}.json`;
export const rowKey = (q) => `${q.id}|${q.market}|${q.line}`;
export const flagKey = (f) => `${rowKey(f)}|${f.side}|${f.book}|${f.band}`;
export const emptyLog = (date, rules = GAP_RULES) => ({ version: rules.version, date, updatedAt: null, games: {}, rows: {}, flags: [], health: { pulls: 0, lastOk: null, lastTry: null, error: null, errorAt: null, backoffUntil: null, books: {}, unmatched: [] } });

/**
 * One pull read into the night's log: { log, opened (row keys), flagged, held, frozen }. `quotes` as `matchQuotes` hands
 * them back, `seen` how many prices each book sent, `statusOf(row)` the lineup or goalie status stored at the time.
 *   - A row opens on the first pull where the line can be compared; `main` when it is the player's main line then.
 *   - `last` moves with every pull before the start. A game not open is left exactly as it stands.
 *   - A flag is a player, market, line, side, book and band, at the price first seen in that band; it is never repriced.
 *     Per player, market and band one leads (`lead`, the best value of the first pull that has any); the rest are related.
 *     A flag names its row by `id`, `market` and `line` (`rowOfFlag`), so the names are stored once.
 *   - `held` is answered at the next pull: that book still at that price or better. A book that sent nothing at all answers nothing.
 */
export function mergeGapLog(prev, quotes, { now, date, schedule, seen = {}, statusOf = () => null, rules = GAP_RULES }) {
  const at = new Date(now).toISOString();
  const base = prev || emptyLog(date, rules);
  const log = { ...base, updatedAt: at, games: { ...base.games }, rows: { ...base.rows }, flags: base.flags.map((f) => ({ ...f })) };
  const open = new Map((schedule || []).filter((g) => isOpen(g, now)).map((g) => [String(g.id), g]));
  let frozen = 0;
  for (const g of schedule || []) {
    if (open.has(String(g.id))) log.games[g.id] = { away: g.away, home: g.home, start: g.startTimeUTC, at };
    else if (log.games[g.id]) frozen += 1;
  }
  const live = quotes.filter((q) => open.has(String(q.gameId)));
  const byKey = new Map(live.map((q) => [rowKey(q), q]));

  let held = 0;
  for (const f of log.flags) {
    if (f.held != null || !open.has(String(f.game)) || !(f.at < at) || !seen[f.book]) continue;
    const now2 = byKey.get(rowKey(f))?.books[f.book]?.[f.side === 'over' ? 0 : 1];
    f.held = now2 != null && decimalOf(now2) >= decimalOf(f.price) - 1e-9;
    f.heldAt = at;
    held += 1;
  }

  const groups = new Map();
  for (const q of live) { const k = `${q.id}|${q.market}`; (groups.get(k) || groups.set(k, []).get(k)).push(q); }
  const hasMain = new Set(Object.values(log.rows).filter((r) => r.main).map((r) => `${r.id}|${r.market}`));
  const known = new Set(log.flags.map(flagKey));
  const leads = new Set(log.flags.filter((f) => f.lead).map((f) => `${f.id}|${f.market}|${f.band}`));
  const opened = []; let flagged = 0;
  for (const [player, list] of groups) {
    const mainLine = mainLineOf(list);
    const fresh = [];
    for (const q of list) {
      const key = rowKey(q); const had = log.rows[key]; const type = comparable(q, rules);
      if (!had && !type) continue;
      const read = { at, books: q.books };
      if (had) log.rows[key] = { ...had, last: read };
      else {
        const main = q.line === mainLine && !hasMain.has(player);
        if (main) hasMain.add(player);
        log.rows[key] = { game: q.gameId, id: q.id, name: q.name, team: q.team, opp: q.opp, market: q.market, line: q.line, main, type, first: read, last: read, pat: null };
        opened.push(key);
      }
      for (const f of flagsOf(q, rules)) {
        const fkey = flagKey({ ...f, id: q.id, market: q.market, line: q.line });
        if (!known.has(fkey)) fresh.push({ fkey, key, q, f });
      }
    }
    // The best value first, so the pull's leader is written before the ones that name it.
    fresh.sort((a, b) => (b.f.ev ?? b.f.over) - (a.f.ev ?? a.f.over) || (a.fkey < b.fkey ? -1 : 1));
    for (const { fkey, key, q, f } of fresh) {
      const slot = `${player}|${f.band}`; const lead = !leads.has(slot);
      leads.add(slot);
      known.add(fkey);
      const row = log.rows[key];
      // The prices at the flag, once a line and a pull; the first read already holds its own.
      if (row.first.at !== at && !row.snaps?.[at]) log.rows[key] = { ...row, snaps: { ...(row.snaps || {}), [at]: q.books } };
      const { kind, fair, n, ev, over, ...bet } = f;
      log.flags.push({
        game: q.gameId, id: q.id, market: q.market, line: q.line, ...bet, kind, n, ...(kind === 'two' ? { fair, ev } : { over }),
        at, quotedAt: q.quotedAt?.[f.book]?.[f.side === 'over' ? 0 : 1] || null,
        hoursOut: Math.round(((Date.parse(open.get(String(q.gameId)).startTimeUTC) - now) / (60 * MIN)) * 100) / 100,
        lead, held: null, status: statusOf(q),
      });
      flagged += 1;
    }
  }
  return { log, opened, flagged, held, frozen };
}

export const rowOfFlag = (log, flag) => log?.rows?.[rowKey(flag)] || null;
/** Every book's prices as they stood when a flag was made. */
export const booksAtFlag = (row, flag) => (row?.first?.at === flag.at ? row.first.books : row?.snaps?.[flag.at] || null);

// ── The patterns, saved once ────────────────────────────────────────────────────────────────────────────────────

/**
 * What the patterns, the board and the market said of a line at its first read, saved once and never computed again:
 * { at, fair, n, mark, p, filled, rule, builtThrough, board, why }. Chances are of the over (an under reads 1 − p). Null
 * where nothing is to be kept (saves, a goal without a two-sided fair chance). `why` when the pattern has no read.
 */
export function patternRead(row, { pills = null, builtThrough = null, board = null, why = null } = {}) {
  if (row.pat || row.market === 'saves') return row.pat || null;
  const fair = fairOf(row.first.books);
  if (fair.p == null) return null;
  const mark = patternMarkOf(row.market, row.line);
  const pill = mark ? pills?.[mark] || null : null;
  return {
    at: row.first.at, fair: fair.p, n: fair.n, mark, p: isNum(pill?.p) ? pill.p : null, filled: !!pill?.selected, rule: pill?.rule || null, builtThrough,
    board: isNum(board) ? board : null, why: isNum(pill?.p) ? null : !mark ? 'no pattern at this line' : why || 'not in the lineup at the first read',
  };
}

// ── 5. When to pull ─────────────────────────────────────────────────────────────────────────────────────────────

export const PULL_TIMING = Object.freeze({ nearMin: 90, farMin: 60, minGapMin: 8, backoffMin: 30 });

/**
 * Whether a look pulls: { pull, why }. Nothing without a game still to start; every look inside 90 minutes of one (never two
 * within 8, so two callers at once are one pull); once an hour before that; nothing while backed off after a failure.
 */
export function pullDecision({ schedule, health = null, now, timing = PULL_TIMING }) {
  const starts = (schedule || []).filter((g) => isOpen(g, now)).map((g) => Date.parse(g.startTimeUTC));
  if (!starts.length) return { pull: false, why: 'no game still to start' };
  if (health?.backoffUntil && Date.parse(health.backoffUntil) > now) return { pull: false, why: `backed off until ${health.backoffUntil}` };
  const near = Math.min(...starts) - now <= timing.nearMin * MIN;
  const since = health?.lastTry ? now - Date.parse(health.lastTry) : Infinity;
  const gap = (near ? timing.minGapMin : timing.farMin) * MIN;
  return since < gap ? { pull: false, why: near ? 'pulled moments ago' : 'pulled within the hour' } : { pull: true, why: near ? 'a game starts within 90 minutes' : 'the hourly read' };
}

/** The health block after a failed pull: the error, and no try for `backoffMin`. */
export function failedHealth(health, { now, error, status = null, timing = PULL_TIMING }) {
  const at = new Date(now).toISOString();
  return { ...(health || {}), lastTry: at, error: String(error).slice(0, 200), errorStatus: status, errorAt: at, backoffUntil: new Date(now + timing.backoffMin * MIN).toISOString() };
}

