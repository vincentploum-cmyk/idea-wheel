// The NBA closing-line log and its grading (Vincent, 2026-12-14: "We should be smarter and find ways to beat the books").
// The result of a bet is noise over a few hundred plays; how the price taken stood against the market's last word before the
// tip (the closing line value) is the read that settles in weeks. Two questions, both graded off what the board printed
// before each game's tip:
//   1. The best bets: did the price the board picked beat the closing no-vig chance? (`clv`: the closing no-vig chance of
//      the side less the chance its price implied when the pick first showed, in points; `closeEv`: the pick's value at
//      that price on the closing chance.)
//   2. The board's own number: when it disagreed with the books at first sight, did the market move its way by the close?
//      (`lead`: the board's own chance — its calibration, no price in it — less the books' no-vig chance at the first read;
//      `move`: the closing no-vig chance less that first one.) A slope over 0 is information the market did not have yet,
//      the only kind that beats the books for long; it is what the market read's trust (lib/picks/calibration.js) should
//      grow toward.
//
// The log keeps, per game, every main line the market read prices (lib/picks/board.js ladderOf: two-sided, `minBooks`
// books or more) as it stood at its first read and at its last before the tip, at clv/nba/<date>.json (lib/nba/store.js
// logClv). A row opens on a main line; a later read of the same line (main or alternate, the main having moved) updates its
// close; a game started is never written again. Pure: no fetch, no store.
import { impliedProb } from '../nfl/odds';

export const CLV_VERSION = 1;
/** The least gap between the board's own chance and the books' for the market-move read (`lead`, either way). */
export const LEAD_MIN = 0.02;
/**
 * Every logged price's edge at its first read (the side's printed chance less its price's), in bands down past the floor:
 * where the closing line holds is where the best bets' floor belongs (the market read's `edgeMin`, 3 points on 2026-12-14,
 * set before any close was logged).
 */
export const FLOOR_BANDS = [
  { key: 'neg', label: 'under 0', lo: -9, hi: 0 },
  { key: 'f0', label: '0–1 pt', lo: 0, hi: 0.01 },
  { key: 'f1', label: '1–2 pts', lo: 0.01, hi: 0.02 },
  { key: 'f2', label: '2–3 pts', lo: 0.02, hi: 0.03 },
  { key: 'f3', label: '3–5 pts', lo: 0.03, hi: 0.05 },
  { key: 'f5', label: '5+ pts', lo: 0.05, hi: 9 },
];
/** The pick's edge bands the grade splits by (the market read's floor is 3 points). */
export const EDGE_BANDS = [
  { key: 'e3', label: '3–5 pts', lo: 0.03, hi: 0.05 },
  { key: 'e5', label: '5–8 pts', lo: 0.05, hi: 0.08 },
  { key: 'e8', label: '8+ pts', lo: 0.08, hi: 9 },
];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const r4 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10000) / 10000);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const dec = (odds) => (odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds);
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

/** A game has started: final, ESPN past its pre-game state, or its tip time passed. */
export function started(g, now = Date.now()) {
  if (!g) return false;
  if (g.final) return true;
  if (g.state && g.state !== 'pre') return true;
  const t = g.date ? Date.parse(g.date) : NaN;
  return Number.isFinite(t) && t <= now;
}

const sidesOfGame = (g) => (Array.isArray(g?.sides) ? g.sides.map((s) => [s.team, s]) : [g?.away, g?.home].map((t) => [t, g?.sides?.[t]]));

/**
 * A board game's market reads: every rung of an active player's ladders the market read priced (two-sided, enough books),
 * main or alternate. { id, key, player, team, market, line, main, snap } with `snap` the read as it stood.
 */
export function clvReadsOf(game) {
  const out = [];
  for (const [team, side] of sidesOfGame(game)) {
    for (const pl of side?.players || []) {
      if (pl.out || pl.idle) continue;
      for (const [market, rungs] of Object.entries(pl.ladders || {})) {
        for (const r of rungs || []) {
          if (!r?.marketRead || !isNum(r.noVig) || !isNum(r.line)) continue;
          out.push({
            id: `${pl.key}|${market}|${r.line}`, key: pl.key, player: pl.player, team: side?.team || team, market, line: r.line, main: !!r.main,
            snap: { noVig: r3(r.noVig), books: r.books || 0, odds: r.odds ?? null, underOdds: r.underOdds ?? null, book: r.book || null, underBook: r.underBook || r.book || null, p: r3(r.p), own: r3(r.own), trust: r.marketRead.trust ?? null },
          });
        }
      }
    }
  }
  return out;
}

/** The board's best bets on the market read for one game: id (player|market|line) → { side, odds, book, p, edge, ev }. */
export function clvPicksOf(best, gameId) {
  const out = new Map();
  for (const x of best || []) {
    if (x.game !== gameId || !x.marketRead || (x.side !== 'over' && x.side !== 'under') || !isNum(x.odds)) continue;
    const id = `${x.key}|${x.market}|${x.line}`;
    if (!out.has(id)) out.set(id, { side: x.side, odds: x.odds, book: x.book || null, p: r3(x.p), edge: r3(x.edge), ev: r3(x.ev) });
  }
  return out;
}

/**
 * The night's log with a board read into it. A game not yet started: each main line the market read prices opens a row
 * (`first`, the read at that moment) or moves its close (`last`); an alternate rung at a logged line moves its close too (the
 * main line moved past it); the board's best bet on a row is kept as it first showed (`pick`, the price then) and as it
 * stands (`pickNow`: the side, or null once it left the list). A started game keeps what was logged before its tip.
 * Returns { log, logged, frozen, late, rows }.
 */
export function mergeClvLog(prev, board, { now = Date.now(), pullAt = null } = {}) {
  const at = new Date(now).toISOString();
  const log = { version: CLV_VERSION, date: board?.date || prev?.date || null, updatedAt: at, games: { ...(prev?.version === CLV_VERSION ? prev.games || {} : {}) } };
  let logged = 0; let frozen = 0; let late = 0; let rowsOut = 0;
  for (const g of board?.games || []) {
    if (started(g, now)) { if (log.games[g.id]) frozen++; else late++; continue; }
    const reads = clvReadsOf(g);
    if (!reads.length) continue;
    const picks = clvPicksOf(board?.best, g.id);
    const rows = { ...(log.games[g.id]?.rows || {}) };
    const mainNow = new Map();
    for (const x of reads) if (x.main) mainNow.set(`${x.key}|${x.market}`, x.line);
    for (const x of reads) {
      const had = rows[x.id];
      if (!had) {
        if (!x.main) continue;
        rows[x.id] = { key: x.key, player: x.player, team: x.team, market: x.market, line: x.line, first: { at, pullAt, ...x.snap }, last: { at, pullAt, ...x.snap }, mainLine: x.line, pick: null, pickNow: null };
      } else {
        rows[x.id] = { ...had, last: { at, pullAt, ...x.snap } };
      }
    }
    for (const [id, row] of Object.entries(rows)) {
      const ml = mainNow.get(`${row.key}|${row.market}`);
      const pk = picks.get(id) || null;
      rows[id] = { ...row, mainLine: ml ?? row.mainLine, pick: row.pick || (pk ? { ...pk, at, pullAt } : null), pickNow: pk ? pk.side : null };
    }
    log.games[g.id] = { at, pullAt, start: g.date || null, away: g.away, home: g.home, rows };
    logged++; rowsOut += Object.keys(rows).length;
  }
  return { log, logged, frozen, late, rows: rowsOut };
}

/** The scores of a list of { p, hit }: n, average said, hit rate, Brier, log loss. */
function score(list) {
  if (!list.length) return { n: 0, avg: null, hit: null, brier: null, logLoss: null };
  const c = (p) => Math.min(0.999, Math.max(0.001, p));
  return {
    n: list.length,
    avg: r3(mean(list.map((x) => x.p))),
    hit: r3(mean(list.map((x) => x.hit))),
    brier: r4(mean(list.map((x) => (x.p - x.hit) ** 2))),
    logLoss: r4(mean(list.map((x) => -(x.hit ? Math.log(c(x.p)) : Math.log(1 - c(x.p)))))),
  };
}

const sideChance = (snap, side) => (snap && isNum(snap.noVig) ? (side === 'under' ? 1 - snap.noVig : snap.noVig) : null);
/**
 * Whether `b` is a later read of the market than `a`: a newer pull of the prices (`pullAt`), where both name one — a board
 * built twice off one pull (a page's build after the refresh's) is no close — else a later log (`at`).
 */
export const laterRead = (a, b) => (!a || !b ? false : a.pullAt && b.pullAt ? b.pullAt > a.pullAt : !!(b.at && a.at && b.at > a.at));

/** One pick read against the close: its price's chance, the closing chance of its side, the CLV, the result. */
export function pickClv(row, actual) {
  const pk = row?.pick;
  if (!pk || !isNum(pk.odds)) return null;
  const implied = impliedProb(pk.odds);
  const open = sideChance(row.first, pk.side);
  const close = sideChance(row.last, pk.side);
  if (implied == null || close == null) return null;
  const hit = isNum(actual) && actual !== row.line ? ((pk.side === 'over') === (actual > row.line) ? 1 : 0) : null;
  return {
    side: pk.side, odds: pk.odds, book: pk.book || null, edge: pk.edge ?? null, implied: r3(implied), open: r3(open), close: r3(close),
    clv: r3(close - implied), closeEv: r3(close * dec(pk.odds) - 1), moved: open == null ? null : r3(close - open),
    // A close read off the pick's own pull says nothing: the price is its own close.
    seen: laterRead(pk, row.last),
    lineMoved: isNum(row.mainLine) && row.mainLine !== row.line ? r3(row.mainLine - row.line) : 0,
    hit, ret: hit == null ? null : hit ? r3(dec(pk.odds) - 1) : -1,
  };
}

function pickSummary(list) {
  const seen = list.filter((x) => x.seen);
  const done = list.filter((x) => x.hit != null);
  return {
    n: list.length,
    seen: seen.length,
    beat: seen.length ? r3(mean(seen.map((x) => (x.clv > 0 ? 1 : 0)))) : null,
    clv: seen.length ? r3(mean(seen.map((x) => x.clv))) : null,
    closeEv: seen.length ? r3(mean(seen.map((x) => x.closeEv))) : null,
    moved: seen.length ? r3(mean(seen.map((x) => x.moved).filter(isNum))) : null,
    graded: done.length,
    hits: done.filter((x) => x.hit).length,
    hit: done.length ? r3(mean(done.map((x) => x.hit))) : null,
    roi: done.length ? r3(mean(done.map((x) => x.ret))) : null,
  };
}

/**
 * The market move read: on rows read twice or more before the tip where the board's own chance stood LEAD_MIN or more off the
 * books' at the first read, how far the books' no-vig chance moved toward it. `agree` the share of moves its way (moves of
 * zero left out), `toward` the average move its way in points, `slope` the move per point of lead (least squares through 0).
 */
function moveRead(list) {
  const rows = list.filter((x) => Math.abs(x.lead) >= LEAD_MIN);
  const moved = rows.filter((x) => x.move !== 0);
  const ll = rows.reduce((a, x) => a + x.lead * x.lead, 0);
  return {
    n: rows.length,
    moved: moved.length,
    agree: moved.length ? r3(mean(moved.map((x) => (sign(x.move) === sign(x.lead) ? 1 : 0)))) : null,
    toward: rows.length ? r4(mean(rows.map((x) => sign(x.lead) * x.move))) : null,
    slope: ll > 0 ? r3(rows.reduce((a, x) => a + x.lead * x.move, 0) / ll) : null,
  };
}

/**
 * The log graded. `entries`: [{ date, game, row, actual }] — a logged row and his figure for the market (null when he did not
 * play, undefined before the box score is in). Returns the picks against the close (all, per market, per edge band), the
 * market-move read (all, per market), every price against the close by its edge at the first read (`floor`, FLOOR_BANDS),
 * the chances against the results (the books' at the first read and at the close, the board's printed market read and its
 * own), and a line a night.
 */
export function gradeClv(entries) {
  const list = (entries || []).filter((e) => e?.row?.first && e?.row?.last);
  const picks = list.map((e) => ({ e, c: pickClv(e.row, e.actual) })).filter((x) => x.c);
  const byKey = (items, keyOf) => { const m = {}; for (const x of items) (m[keyOf(x)] ||= []).push(x); return m; };
  const pickBy = (keyOf) => Object.fromEntries(Object.entries(byKey(picks, keyOf)).sort().map(([k, xs]) => [k, pickSummary(xs.map((x) => x.c))]));
  const bandOf = (edge) => (EDGE_BANDS.find((b) => isNum(edge) && edge >= b.lo && edge < b.hi) || { key: 'other' }).key;

  const moves = list.filter((e) => isNum(e.row.first.own) && isNum(e.row.first.noVig) && isNum(e.row.last.noVig) && laterRead(e.row.first, e.row.last))
    .map((e) => ({ market: e.row.market, lead: e.row.first.own - e.row.first.noVig, move: e.row.last.noVig - e.row.first.noVig }));
  const moveBy = Object.fromEntries(Object.entries(byKey(moves, (x) => x.market)).sort().map(([k, xs]) => [k, moveRead(xs)]));

  // Every price at its first read, both sides, against the close: { edge, clv, closeEv } by FLOOR_BANDS (read again off a later pull).
  const prices = [];
  for (const e of list) {
    const { first, last } = e.row;
    if (!laterRead(first, last) || !isNum(first.p)) continue;
    for (const side of ['over', 'under']) {
      const odds = side === 'over' ? first.odds : first.underOdds;
      const implied = isNum(odds) ? impliedProb(odds) : null;
      const close = sideChance(last, side);
      if (implied == null || close == null) continue;
      const p = side === 'over' ? first.p : 1 - first.p;
      prices.push({ edge: p - implied, clv: close - implied, closeEv: close * dec(odds) - 1, likes: p >= 0.5 });
    }
  }
  const floor = FLOOR_BANDS.map((b) => {
    const xs = prices.filter((x) => x.likes && x.edge >= b.lo && x.edge < b.hi);
    return { key: b.key, label: b.label, n: xs.length, beat: xs.length ? r3(mean(xs.map((x) => (x.clv > 0 ? 1 : 0)))) : null, clv: xs.length ? r3(mean(xs.map((x) => x.clv))) : null, closeEv: xs.length ? r3(mean(xs.map((x) => x.closeEv))) : null };
  });

  const graded = list.filter((e) => isNum(e.actual) && e.actual !== e.row.line).map((e) => ({ row: e.row, hit: e.actual > e.row.line ? 1 : 0 }));
  const chanceOf = (pick) => score(graded.map((x) => ({ p: pick(x.row), hit: x.hit })).filter((x) => isNum(x.p)));
  const chances = { n: graded.length, open: chanceOf((r) => r.first.noVig), close: chanceOf((r) => r.last.noVig), printed: chanceOf((r) => r.first.p), own: chanceOf((r) => r.first.own) };

  const nights = Object.entries(byKey(list, (e) => e.date)).sort().map(([date, es]) => {
    const pk = picks.filter((x) => x.e.date === date).map((x) => x.c);
    const s = pickSummary(pk);
    return { date, games: new Set(es.map((e) => e.game)).size, rows: es.length, picks: s.n, beat: s.beat, clv: s.clv, roi: s.roi };
  });
  return {
    rows: list.length,
    nights: nights.length,
    picks: { all: pickSummary(picks.map((x) => x.c)), byMarket: pickBy((x) => x.e.row.market), byEdge: pickBy((x) => bandOf(x.c.edge)), bySide: pickBy((x) => x.c.side) },
    move: { leadMin: LEAD_MIN, all: moveRead(moves), byMarket: moveBy },
    // The side the read gives half or more, at its price, by its edge at the first read: where the close holds.
    floor,
    chances,
    byDate: nights,
  };
}

/** One line for the Mispriced tab: the logged best bets against the close, the record beside it. Null before a graded pick. */
export function clvRecordLine(report) {
  const a = report?.picks?.all;
  if (!a || !a.seen) return null;
  const pts = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)} pts`;
  const pct = (v) => `${Math.round(v * 100)}%`;
  const parts = [`Closing-line log, ${report.nights} night${report.nights === 1 ? '' : 's'}: ${a.seen} best bet${a.seen === 1 ? '' : 's'} read again before the tip beat the closing no-vig price ${pct(a.beat)} of the time, ${pts(a.clv)} on average (value at the close ${a.closeEv >= 0 ? '+' : '−'}${Math.abs(Math.round(a.closeEv * 100))}%)`];
  if (a.graded) parts.push(`graded ${a.hits}-${a.graded - a.hits}, ${a.roi >= 0 ? '+' : '−'}${Math.abs(Math.round(a.roi * 100))}% a unit`);
  const m = report.move?.all;
  if (m?.moved) parts.push(`where the model disagreed with the books, the market moved its way ${pct(m.agree)} of the time`);
  return `${parts.join('; ')}.`;
}
