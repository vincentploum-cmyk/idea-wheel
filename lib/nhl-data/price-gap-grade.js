// The price gaps, graded (price-gap-pure.js has the log). Each flag at the price it was first seen at, against
//   the close   the line's last read, later than the flag's own pull and at most 45 minutes before the start: the fair chance
//               worked out the same way, the flagged book out again. closeEv = closing fair × the flagged decimal − 1.
//   the result  a flat unit at the flagged price, off the stored box score.
// and the test of the patterns against the price: logit(result) = a + logit(fair) + c × (logit(pattern) − logit(fair)). c = 0
// means the price already knows what the pattern knows. Intervals resample whole nights: the players of one night are not
// independent. The bars are GAP_RULES', set before the first live night; under them nothing is judged. Pure.
import { decimalOf } from './edge-pure';
import { GAP_RULES, GAP_MARKETS, fairOf, rowOfFlag } from './price-gap-pure';
import { laterRead } from '../picks/clv';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r4 = (v) => (isNum(v) ? Math.round(v * 10000) / 10000 : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const clamp = (p) => Math.min(0.99, Math.max(0.01, p));
const logit = (p) => Math.log(clamp(p) / (1 - clamp(p)));
const sigma = (x) => 1 / (1 + Math.exp(-x));

// ── The close and the result ────────────────────────────────────────────────────────────────────────────────────

/** The closing read of a flag: { p, n, at } of its side, or { why } when it has none. */
export function closeOf(flag, row, start, rules = GAP_RULES) {
  if (flag.kind !== 'two') return { why: 'one-sided' };
  if (!laterRead({ at: flag.at }, row?.last)) return { why: 'no later pull' };
  const before = (Date.parse(start) - Date.parse(row.last.at)) / 60000;
  if (!(before >= 0 && before <= rules.closeWithinMin)) return { why: 'last read too early' };
  const fair = fairOf(row.last.books, flag.book, rules);
  if (fair.p == null) return { why: 'too few books at the close' };
  return { p: r4(flag.side === 'over' ? fair.p : 1 - fair.p), n: fair.n, at: row.last.at };
}

/**
 * A player's figure from a stored game ({ skaters, goalies }): undefined without a box score (not settled), null when he
 * did not play (a goalie: did not start), which voids the bet.
 */
export function figureOf(game, id, market) {
  if (!game?.skaters?.length) return undefined;
  if (market === 'saves') { const g = (game.goalies || []).find((x) => String(x.id) === String(id)); return g && g.starter && g.toi > 0 ? Number(g.sv) || 0 : null; }
  const s = game.skaters.find((x) => String(x.id) === String(id));
  return s && s.toi > 0 ? Number(market === 'goal' ? s.g : s.sog) || 0 : null;
}

/** 'open' (no box score), 'void', 'push', 'win' or 'loss'. */
export function settle(side, line, figure) {
  if (figure === undefined) return 'open';
  if (figure === null) return 'void';
  if (figure === line) return 'push';
  return (figure > line) === (side === 'over') ? 'win' : 'loss';
}

/** Every flag of a night's log graded, small enough to keep: `games` the date's stored games by id. */
export function gradeNight(log, games) {
  const flags = [];
  for (const f of log?.flags || []) {
    if (!f.lead) continue;     // one a player, market and band
    const row = rowOfFlag(log, f); const start = log.games[f.game]?.start;
    if (!row) continue;
    const d = decimalOf(f.price);
    const close = closeOf(f, row, start);
    const result = settle(f.side, f.line, figureOf(games?.[f.game], f.id, f.market));
    flags.push({
      date: log.date, market: f.market, side: f.side, book: f.book, band: f.band, kind: f.kind, hoursOut: f.hoursOut, held: f.held, ev: f.ev ?? null,
      closeEv: close.p == null ? null : r4(close.p * d - 1), noClose: close.why || null, result, needed: r4(1 / d), ret: result === 'win' ? r4(d - 1) : result === 'loss' ? -1 : result === 'push' ? 0 : null,
    });
  }
  // The patterns' test: the main line of each player and market, as saved at its first read.
  const lines = [];
  for (const row of Object.values(log?.rows || {})) {
    if (!row.main || !row.pat) continue;
    const got = settle('over', row.line, figureOf(games?.[row.game], row.id, row.market));
    lines.push({ date: log.date, market: row.market, fair: row.pat.fair, p: row.pat.p, board: row.pat.board, hit: got === 'win' ? 1 : got === 'loss' ? 0 : null });
  }
  return { date: log.date, version: log.version, flags, lines };
}

// ── The figures ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A small seeded generator, so the same log always prints the same interval. */
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** The 95% interval of `stat(rows)`, whole nights drawn with replacement: [lo, hi], or null under two nights. */
export function nightInterval(rows, stat, { draws = 1000, seed = 20261226 } = {}) {
  const nights = Object.values(rows.reduce((m, r) => { (m[r.date] ||= []).push(r); return m; }, {}));
  if (nights.length < 2) return null;
  const rnd = seeded(seed); const got = [];
  for (let i = 0; i < draws; i++) {
    const v = stat(nights.flatMap(() => nights[Math.floor(rnd() * nights.length)]));
    if (isNum(v)) got.push(v);
  }
  if (got.length < draws / 2) return null;
  got.sort((a, b) => a - b);
  return [r4(got[Math.floor(got.length * 0.025)]), r4(got[Math.ceil(got.length * 0.975) - 1])];
}

/**
 * A group of graded flags. The counts always; each figure only on `few` or more of what it is made of (null = too few).
 * `hit` and `needed` (the hit rate the prices asked) leave the pushes out; `ret` is a flat unit's average, a push 0.
 */
export function flagSummary(list, rules = GAP_RULES) {
  const closed = list.filter((f) => f.closeEv != null); const looked = list.filter((f) => f.held != null);
  const paid = list.filter((f) => f.ret != null); const decided = list.filter((f) => f.result === 'win' || f.result === 'loss');
  const on = (xs, fn) => (xs.length >= rules.few ? r4(mean(xs.map(fn))) : null);
  return {
    n: list.length, few: list.length < rules.few,
    closed: closed.length, noClose: list.length - closed.length, beat: on(closed, (f) => (f.closeEv > 0 ? 1 : 0)), closeEv: on(closed, (f) => f.closeEv),
    looked: looked.length, held: on(looked, (f) => (f.held ? 1 : 0)),
    settled: paid.length, voids: list.filter((f) => f.result === 'void').length, open: list.filter((f) => f.result === 'open').length,
    ret: on(paid, (f) => f.ret), hit: on(decided, (f) => (f.result === 'win' ? 1 : 0)), needed: on(decided, (f) => f.needed),
  };
}

const HOURS = [['under 1.5 h', 0, 1.5], ['1.5–4 h', 1.5, 4], ['4–8 h', 4, 8], ['8 h or more', 8, Infinity]];
export const hoursKey = (h) => HOURS.find(([, lo, hi]) => h >= lo && h < hi)?.[0] || 'unknown';
const groupBy = (list, keyOf, rules) => { const m = new Map(); for (const f of list) { const k = keyOf(f); (m.get(k) || m.set(k, []).get(k)).push(f); } return [...m].map(([key, xs]) => ({ key, ...flagSummary(xs, rules) })).sort((a, b) => b.n - a.n); };

// ── The verdicts, fixed in advance ──────────────────────────────────────────────────────────────────────────────

/**
 * The price gaps' verdict on two-sided 'gap' flags with a valid close: { state: 'locked' | 'promising' | 'none' | 'unproven',
 * flags, nights, needFlags, needNights } and, once unlocked, closeEv, its interval and the share that held.
 */
export function gapVerdict(flags, rules = GAP_RULES) {
  const xs = flags.filter((f) => f.kind === 'two' && f.band === 'gap' && f.closeEv != null);
  const nights = new Set(xs.map((f) => f.date)).size;
  const base = { flags: xs.length, nights, needFlags: rules.verdict.flags, needNights: rules.verdict.nights };
  if (xs.length < rules.verdict.flags || nights < rules.verdict.nights) return { state: 'locked', ...base };
  const avg = mean(xs.map((f) => f.closeEv));
  const ci = nightInterval(xs, (rows) => mean(rows.map((f) => f.closeEv)));
  const looked = xs.filter((f) => f.held != null); const held = looked.length ? mean(looked.map((f) => (f.held ? 1 : 0))) : null;
  const state = avg <= 0 ? 'none' : ci && ci[0] > 0 && held != null && held >= rules.verdict.held ? 'promising' : 'unproven';
  return { state, ...base, closeEv: r4(avg), ci, held: r4(held) };
}

/** (a, c) of logit(hit) = a + logit(fair) + c × (logit(p) − logit(fair)), by Newton's method; null when it does not settle. */
export function fitTest(rows) {
  if (rows.length < 20) return null;
  const xs = rows.map((r) => ({ o: logit(r.fair), x: logit(r.p) - logit(r.fair), y: r.hit }));
  let a = 0; let c = 0;
  for (let i = 0; i < 30; i++) {
    let ga = 0; let gc = 0; let aa = 1e-9; let ac = 0; let cc = 1e-9;
    for (const r of xs) { const q = sigma(a + r.o + c * r.x); const w = q * (1 - q); ga += r.y - q; gc += (r.y - q) * r.x; aa += w; ac += w * r.x; cc += w * r.x * r.x; }
    const det = aa * cc - ac * ac;
    if (!(det > 1e-12)) return null;
    const da = (cc * ga - ac * gc) / det; const dc = (aa * gc - ac * ga) / det;
    a += da; c += dc;
    if (!isNum(a) || !isNum(c) || Math.abs(a) > 20 || Math.abs(c) > 50) return null;
    if (Math.abs(da) + Math.abs(dc) < 1e-8) return { a, c };
  }
  return null;
}

const scoreOf = (ps) => ({ logLoss: r4(mean(ps.map(({ p, y }) => -Math.log(clamp(y ? p : 1 - p))))), brier: r4(mean(ps.map(({ p, y }) => (p - y) ** 2))) });

/** Every night scored by a fit on the nights before it alone: { n, nights, fair, test } (log loss and Brier each), or null before there is enough to fit on. */
export function laterNights(rows, { trainNights = GAP_RULES.patterns.trainNights, trainRows = GAP_RULES.patterns.trainRows } = {}) {
  const nights = [...new Set(rows.map((r) => r.date))].sort();
  const fair = []; const test = []; let scored = 0;
  for (let i = trainNights; i < nights.length; i++) {
    const before = rows.filter((r) => r.date < nights[i]);
    const fit = before.length >= trainRows ? fitTest(before) : null;
    if (!fit) continue;
    scored += 1;
    for (const r of rows) if (r.date === nights[i]) { fair.push({ p: r.fair, y: r.hit }); test.push({ p: sigma(fit.a + logit(r.fair) + fit.c * (logit(r.p) - logit(r.fair))), y: r.hit }); }
  }
  return fair.length ? { n: fair.length, nights: scored, fair: scoreOf(fair), test: scoreOf(test) } : null;
}

/** The test's figures on rows of { date, fair, p, hit }: c, its interval by night, and the later nights' scores. */
export function runTest(rows, { draws = 400 } = {}) {
  const fit = fitTest(rows);
  return { n: rows.length, nights: new Set(rows.map((r) => r.date)).size, a: r4(fit?.a), c: r4(fit?.c), ci: fit ? nightInterval(rows, (xs) => fitTest(xs)?.c ?? null, { draws }) : null, later: laterNights(rows) };
}

/** The patterns' verdict (`key` 'p') or the board's (`key` 'board'): 'locked', 'adds' or 'nothing'. */
export function patternVerdict(lines, { key = 'p', rules = GAP_RULES } = {}) {
  const rows = lines.filter((l) => l.hit != null && isNum(l[key]) && isNum(l.fair)).map((l) => ({ date: l.date, fair: l.fair, p: l[key], hit: l.hit }));
  const nights = new Set(rows.map((r) => r.date)).size;
  const base = { rows: rows.length, nights, needRows: rules.patterns.rows, needNights: rules.patterns.nights };
  if (rows.length < rules.patterns.rows || nights < rules.patterns.nights) return { state: 'locked', ...base };
  const t = runTest(rows);
  const adds = t.ci && t.ci[0] > 0 && t.later && t.later.test.logLoss < t.later.fair.logLoss;
  return { state: adds ? 'adds' : 'nothing', ...base, test: t };
}

/** The whole record from the graded nights (`gradeNight`): this version's nights from its start date alone. */
export function gapReport(nights, rules = GAP_RULES) {
  const mine = nights.filter((n) => n && n.version === rules.version && n.date >= rules.from);
  const flags = mine.flatMap((n) => n.flags); const lines = mine.flatMap((n) => n.lines);
  const gaps = flags.filter((f) => f.kind === 'two' && f.band === 'gap');
  const why = {};
  for (const f of gaps) if (f.noClose) why[f.noClose] = (why[f.noClose] || 0) + 1;
  return {
    version: rules.version, from: rules.from, nights: mine.length, few: rules.few,
    verdict: gapVerdict(flags, rules),
    // The same rule per market, beside the pooled one: goals are most of the gaps and their fair price rests on a few exchanges.
    verdictByMarket: Object.keys(GAP_MARKETS).map((m) => ({ key: m, ...gapVerdict(flags.filter((f) => f.market === m), rules) })),
    record: flagSummary(gaps, rules), noClose: why,
    groups: {
      market: groupBy(gaps, (f) => f.market, rules), book: groupBy(gaps, (f) => f.book, rules), side: groupBy(gaps, (f) => f.side, rules), hours: groupBy(gaps, (f) => hoursKey(f.hoursOut), rules),
      band: groupBy(flags.filter((f) => f.kind === 'two'), (f) => f.band, rules),
    },
    // One-sided goal prices have no fair chance: their results alone, never pooled with the rest.
    outliers: flagSummary(flags.filter((f) => f.kind === 'one'), rules),
    patterns: patternVerdict(lines, { rules }), board: patternVerdict(lines, { key: 'board', rules }),
  };
}

/**
 * The rules a past night may be read with: of `versions` (each with its `builtThrough`), the newest built on games before
 * `date` alone. Null when none is: that night is skipped, never read with rules that saw it.
 */
export function rulesBefore(versions, date) {
  return versions.filter((v) => v?.builtThrough && v.builtThrough < date).sort((a, b) => (a.builtThrough < b.builtThrough ? 1 : -1))[0] || null;
}
