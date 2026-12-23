// The picks boards' chances calibrated to what they have landed (Vincent, 2026-10-30, after the NHL's: "do the same
// calibration for the NBA board"). The board's math is untouched: the hit rates, the ladder's tail and its cleared-it
// half stay what they are, and only the chance the board prints moves, to the rate the same stated chance has landed
// on the season's graded nights (lib/picks/scorecard.js, the plays and the rungs as the board stated them).
//
// Two reads, each fitted per market: a play's chance (`chanceOf` in board.js: his hit rates over the line shrunk toward
// the book's price; over / yes and under / no apart, the two sides read different rates) and a rung's (`ladderOf`: his
// distribution's tail with how often he cleared it; the shuffle, the court's bar, the Tonight table and the card read
// it). The fit is the NHL's (lib/nhl-data/calibration-pure.js `fitHeight`: landed = σ(a + b · logit(stated)), a light
// pull toward the identity, 300 graded chances and 25 hits at least). No export of the site's graded nights had been
// read when this was written, so a fit checks itself before the board prints it: fitted again on the nights before the
// last CHECK_NIGHTS and scored on those nights it never saw, it is applied (`use`) only when it scores better there than
// the chances as stated (Brier, CHECK_MIN chances at least); otherwise the board prints the stated chance.
// Pure: the store learns it, the board and the shuffle apply it.
//
// The book anchor (Vincent, 2026-11-20: "I'm not hitting anything anymore"; docs/audits/2026-11-20-why-picks-miss.md):
// on five graded nights the board said 65-67% and landed 46-50%, and once the book's price was known the stated chance
// added next to nothing (its weight 0.05 beside the price's 0.95; negative on points / rebounds / assists / threes). A
// chance read on its own cannot learn that, so where a play or a rung carries a price a second fit reads both:
// landed = σ(a + wBook · logit(implied) + wModel · (logit(stated) − logit(implied))), pulled toward the book itself
// (a 0, wBook 1, wModel 0), wModel held to 0–1 (the board never bets against its own read), per market and side as the
// fits above, learned on the same graded nights and printed only after it beats the stated-only read on the last
// CHECK_NIGHTS nights it never saw. Its intercept learns the price's margin (no under prices are stored to strip it).
//
// The margin is a one-book over's (Vincent, 2026-12-14, on Kris Murray's rebounds ladder: "this is ridiculous"): every price
// stored before 2026-12-13 was one book's over with no under (Betsafe, Betano, PrizePicks, Sleeper, DraftKings Pick 6; the
// pick'em products' fixed -137 / -145 landed 48%), and that is the margin it learned (rebounds' rungs -0.22). Since the odds
// route (2026-12-13) a line carries the best over of up to 30 books and their no-vig chance; the one-book margin read on it
// put every rung of his ladder under its price (o3.5 at -106, no-vig 51%, his own read 58%: printed 47%, EV -9%) and ringed
// the -24615 rung as the best value. `priceRead`: a line two books or more price is read at the no-vig chance (the best over
// where no under is priced) with no margin, the fit learning the margin on the one-book prices alone; a price at -400 or
// steeper is no read (the fit never saw one). On Dec 13's 2,236 rungs priced both ways the anchor read so scored 0.1793
// (Brier) against 0.1803 with the margin and 0.1799 for the stated chance; rebounds 0.1537 / 0.1559 / 0.1540.
import { fitHeight, calibrate, CAL_MIN } from '../nhl-data/calibration-pure';
import { impliedProb } from '../nfl/odds';

export { CAL_MIN, calibrate };
export const CHECK_NIGHTS = 3;   // the newest nights held out to check a fit
export const CHECK_MIN = 100;    // graded chances the held-out nights need before the check speaks

const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;
const UNDER = new Set(['under', 'no']);
const STEEP = 0.8;   // board.js STEEP_IMPLIED: a price past -400 is no play and teaches the anchor nothing

/** A play's fit key: its market, the under / no side apart. */
export const playKey = (market, side) => (UNDER.has(side) ? `${market}:under` : market);

const brier = (list, f) => list.reduce((s, x) => s + (f(x.p) - x.hit) ** 2, 0) / list.length;

/** One key's fit on its graded chances ({ slate, p, hit }), with the held-out check; null when too thin to fit. */
export function fitChecked(list, nights) {
  const fit = fitHeight(list.map((x) => [x.p, x.hit]));
  if (!fit) return null;
  const cut = nights.length > CHECK_NIGHTS ? nights[nights.length - CHECK_NIGHTS] : null;
  let check = null;
  if (cut) {
    const early = fitHeight(list.filter((x) => x.slate < cut).map((x) => [x.p, x.hit]));
    const late = list.filter((x) => x.slate >= cut);
    if (early && late.length >= CHECK_MIN) check = { from: cut, n: late.length, stated: r4(brier(late, (p) => p)), calibrated: r4(brier(late, (p) => calibrate(early, p))) };
  }
  return { ...fit, check, use: !!check && check.calibrated <= check.stated };
}

export const ANCHOR_RIDGE = 2;   // the pull toward the book's price, in units of the log-likelihood

const clampP = (p) => Math.min(0.999, Math.max(0.001, p));
const lg = (p) => { const q = clampP(p); return Math.log(q / (1 - q)); };
const sg = (z) => 1 / (1 + Math.exp(-z));
export const SHOP_BOOKS = 2;   // a line this many books price is a shopped price: no one-book margin on it

/**
 * The price an anchor reads off a line: { q, margin } (`margin` 1 where the fit's intercept applies), or null for no read.
 * `implied` is the price taken (the best over); `books` how many books price the line; `noVig` their no-vig chance.
 */
export function priceRead(implied, { books = 0, noVig = null } = {}) {
  if (!(implied > 0 && implied < STEEP)) return null;
  if ((books || 0) >= SHOP_BOOKS) return { q: noVig > 0 && noVig < 1 ? noVig : implied, margin: 0 };
  return { q: implied, margin: 1 };
}

const anchorZ = (f, p, read) => read.margin * f.a + f.wBook * lg(read.q) + f.wModel * (lg(p) - lg(read.q));

/** Ridge logistic fit by Newton steps on the free coefficients (`free`), the rest held at `theta`; prior (0, 1, 0) unless given. */
function newton(rows, theta, free, prior = [0, 1, 0]) {
  const t = theta.slice();
  for (let it = 0; it < 60; it++) {
    const k = free.length;
    const g = new Array(k).fill(0); const H = Array.from({ length: k }, () => new Array(k).fill(0));
    free.forEach((j, i) => { g[i] += ANCHOR_RIDGE * (t[j] - prior[j]); H[i][i] += ANCHOR_RIDGE; });
    for (const x of rows) {
      const m = sg(t[0] * x[0] + t[1] * x[1] + t[2] * x[2]); const e = m - x[3]; const v = m * (1 - m);
      free.forEach((j, i) => { g[i] += e * x[j]; free.forEach((l, q) => { H[i][q] += v * x[j] * x[l]; }); });
    }
    // Solve H · d = g (Gaussian elimination; k ≤ 3).
    const A = H.map((row, i) => [...row, g[i]]);
    for (let c = 0; c < k; c++) {
      let piv = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]];
      if (!(Math.abs(A[c][c]) > 1e-12)) return t;
      for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let q = c; q <= k; q++) A[r][q] -= f * A[c][q]; }
    }
    let step = 0;
    free.forEach((j, i) => { const d = A[i][k] / A[i][i]; t[j] -= d; step = Math.max(step, Math.abs(d)); });
    if (step < 1e-9) break;
  }
  return t;
}

/**
 * The book anchor's fit on priced chances ([stated, implied, hit, price?], `price` = { books, noVig } as `priceRead` reads
 * it); null when too thin (CAL_MIN, as the stated-only fit). A shopped price carries no intercept: the margin is learned
 * on the one-book prices alone, the slope on both.
 */
export function fitAnchor(triples) {
  const ok = triples.filter(([p, q, y]) => Number.isFinite(p) && q > 0 && q < 1 && (y === 0 || y === 1));
  const hits = ok.reduce((s, [, , y]) => s + y, 0);
  if (ok.length < CAL_MIN.n || hits < CAL_MIN.hits) return null;
  const rows = ok.map(([p, q, y, price]) => { const r = priceRead(q, price || {}) || { q, margin: 1 }; return [r.margin, lg(r.q), lg(p) - lg(r.q), y]; });
  // The price keeps its own weight (wBook 1): a market's few hundred chances bend it into edges on long shots that are not
  // there (replayed on 2026-11-15..19, a free wBook drifted 0.3-1.5 a market and its "edges" landed 43%). Learned: the
  // margin (a) and how much the stated chance moves off the price (wModel).
  let t = newton(rows, [0, 1, 0], [0, 2]);
  if (t[2] < 0) t = newton(rows, [0, 1, 0], [0]);   // a read that points the wrong way says nothing: the price alone
  else if (t[2] > 1) t = newton(rows, [0, 1, 1], [0]);
  return { n: ok.length, hits, a: r4(t[0]), wBook: r4(t[1]), wModel: r4(t[2]) };
}

/**
 * A stated chance at a price through an anchor fit (null where the fit is off or there is no price to read): `price` =
 * { books, noVig } of the line (`priceRead`).
 */
export function anchored(fit, p, implied, price = {}) {
  if (p == null || !fit?.use) return null;
  const read = priceRead(implied, price || {});
  return read ? r3(sg(anchorZ(fit, p, read))) : null;
}

/** One key's anchor fit with the held-out check against the stated-only read (`stated`: that key's checked fit or null). */
export function anchorChecked(list, nights, stated = null) {
  const triple = (x) => [x.p, x.implied, x.hit, { books: x.books, noVig: x.noVig }];
  const fit = fitAnchor(list.map(triple));
  if (!fit) return null;
  const cut = nights.length > CHECK_NIGHTS ? nights[nights.length - CHECK_NIGHTS] : null;
  let check = null;
  if (cut) {
    const early = fitAnchor(list.filter((x) => x.slate < cut).map(triple));
    const earlyStated = stated?.use ? fitHeight(list.filter((x) => x.slate < cut).map((x) => [x.p, x.hit])) : null;
    const late = list.filter((x) => x.slate >= cut);
    if (early && late.length >= CHECK_MIN) {
      const b = (f) => late.reduce((s, x) => s + (f(x) - x.hit) ** 2, 0) / late.length;
      check = { from: cut, n: late.length, stated: r4(b((x) => (earlyStated ? calibrate(earlyStated, x.p) : x.p))), anchored: r4(b((x) => sg(anchorZ(early, x.p, priceRead(x.implied, x) || { q: x.implied, margin: 1 })))) };
    }
  }
  return { ...fit, check, use: !!check && check.anchored <= check.stated };
}

/**
 * The market read (Vincent, 2026-12-14: "our model is just copying whatever the books know … we should be smarter and find
 * ways to beat the books"; docs/audits/2026-12-14-nba-beat-the-books.md). Where the books price a rung both ways, their
 * no-vig chance (`market`, the vig taken out book by book) is the read to start from, and the board's own chance (`stated`,
 * no price in it) moves it by the weight the graded nights give the board's disagreement:
 *   p = σ(a + logit(market) + trust · (logit(stated) − logit(market)))
 * The book anchor's form with the vig already out of the price (a 0) and the trust held to what the board has earned: on
 * Nov 14 – Dec 13 (2,300–2,600 main lines a stat, the learned trees out of sample) the board's own chance carried 0.16–0.36
 * of its gap to the over's price into what landed, every stat above zero on both halves of the nights but threes. Unlike the
 * anchor the chance is two-sided (the market's is), so the under reads 1 − p.
 */
export const marketChance = (stated, market, { a = 0, trust = 0 } = {}) => {
  if (stated == null || !(market > 0 && market < 1)) return null;
  return r3(sg(a + lg(market) + trust * (lg(stated) - lg(market))));
};
/**
 * What a market's own trust fit needs before the board prints it, and how far it may go (Vincent, 2026-12-23: "build and test
 * the trust cap"; docs/audits/2026-12-23-nba-trust-cap.md). On its ninth night the relearn took rebounds' trust 0.20 → 0.66 and
 * threes' 0.10 → 0.50 on a three-night gain of 0.0006 Brier, and three games made 42 best bets. The fit reads every rung, mostly
 * alternates; a best bet is made on the main line, where the same nights gave threes 0.02 and rebounds 0.28. So:
 *  - `n` two-sided rungs over `nights` nights, the newest `check` of them held out;
 *  - the trust at most `cap` over the audit's (about one standard error of the audit's own figure). Down is free, to 0;
 *  - on the held-out nights' main lines the Brier gain over the audit's trust at least `z` standard errors.
 */
export const MARKET_MIN = { n: 600, nights: 14, check: 7, z: 1.64 };
export const TRUST_CAP = 0.15;
/** The trust read off a market's graded rungs ([stated, market, hit]), pulled toward the audit's `prior` and held to TRUST_CAP over it; null when too thin. `free`: the trust before the cap, where it bit. */
export function fitMarketRead(triples, prior = 0) {
  const ok = triples.filter(([p, q, y]) => Number.isFinite(p) && q > 0 && q < 1 && (y === 0 || y === 1));
  if (ok.length < MARKET_MIN.n) return null;
  const rows = ok.map(([p, q, y]) => [1, lg(q), lg(p) - lg(q), y]);
  const max = Math.min(1, prior + TRUST_CAP);
  let t = newton(rows, [0, 1, prior], [0, 2], [0, 1, prior]);
  const free = t[2];
  if (free < 0) t = newton(rows, [0, 1, 0], [0], [0, 1, 0]);   // the board's read pointing the wrong way says nothing
  else if (free > max) t = newton(rows, [0, 1, max], [0], [0, 1, max]);
  return { n: ok.length, a: r4(t[0]), trust: r4(t[2]), ...(free > max ? { free: r4(free) } : {}) };
}
/**
 * One market's trust fit ({ slate, key, p, market, hit, main }) checked against the audit's trust (`prior`) on the main lines
 * of the newest MARKET_MIN.check nights, which it never saw. `check.z`: the mean Brier gain over its standard error, a player's
 * night one sample. Used (`use`) only at MARKET_MIN.z or better.
 */
export function marketReadChecked(list, prior = 0) {
  const nights = [...new Set(list.map((x) => x.slate))].sort();
  const triple = (x) => [x.p, x.market, x.hit];
  const fit = fitMarketRead(list.map(triple), prior);
  if (!fit) return null;
  let check = null;
  if (nights.length >= MARKET_MIN.nights) {
    const cut = nights[nights.length - MARKET_MIN.check];
    const early = fitMarketRead(list.filter((x) => x.slate < cut).map(triple), prior);
    const late = list.filter((x) => x.slate >= cut && x.main);
    if (early && late.length >= CHECK_MIN) {
      const by = new Map(); let b0 = 0; let b1 = 0;
      late.forEach((x, i) => {
        const was = (marketChance(x.p, x.market, { trust: prior }) - x.hit) ** 2; const now = (marketChance(x.p, x.market, early) - x.hit) ** 2;
        b0 += was; b1 += now;
        const k = x.key ? `${x.slate}|${x.key}` : i; by.set(k, (by.get(k) || 0) + was - now);
      });
      const gains = [...by.values()]; const se = Math.sqrt(gains.reduce((s, g) => s + g * g, 0));
      check = { from: cut, n: late.length, prior: r4(b0 / late.length), fitted: r4(b1 / late.length), z: se > 0 ? Math.round(((b0 - b1) / se) * 100) / 100 : 0 };
    }
  }
  return { ...fit, nights: nights.length, prior, check, use: !!check && check.z >= MARKET_MIN.z };
}
/**
 * The trust a market's rungs are read with: the graded nights' own fit where it holds (`reads.market.rungs`), else the
 * cocktail's audit figure (`marketRead.trust`). A fit stored before the 2026-12-23 rules carries no `check.z` and is not read.
 * { a, trust, from: 'fit' | 'audit' } or null with no market read on.
 */
export function marketTrust(cal, market, spec) {
  if (!spec) return null;
  const f = cal?.reads?.market?.rungs?.[market];
  if (f?.use && f.check?.z >= MARKET_MIN.z) return { a: f.a, trust: f.trust, from: 'fit' };
  const trust = spec.trust?.[market] ?? spec.trust?.default ?? 0;
  return { a: 0, trust, from: 'audit' };
}

/**
 * The calibration from graded slates (gradeBoard records: { key, plays, rungs }), each chance as the board stated it
 * (`raw` when the record carries one): { at, from, to, nights, plays, rungs, reads: { plays: { key: fit }, rungs: { market: fit } } }.
 */
export function calibrationOf(graded, meta = {}) {
  const nights = [...new Set(graded.filter((g) => g.plays?.length || g.rungs?.length).map((g) => g.key))].sort();
  const plays = new Map(); const rungs = new Map(); const pricedPlays = new Map(); const pricedRungs = new Map(); const marketRungs = new Map();
  const add = (map, k, x) => { const list = map.get(k) || []; list.push(x); map.set(k, list); };
  // The market read (`meta.marketRead`, the sport's cocktail): a rung the books priced both ways teaches its trust fit and is
  // left out of the anchor's (the anchor prints only the rungs priced one way, and learned its margin on those).
  const spec = meta.marketRead || null;
  const twoSided = (r) => !!spec && r.noVig > 0 && r.noVig < 1 && (r.books || 0) >= (spec.minBooks ?? 0);
  let nPlays = 0; let nRungs = 0;
  for (const g of graded) {
    for (const x of g.plays || []) { const p = x.raw ?? x.p; if (!Number.isFinite(p) || (x.hit !== 0 && x.hit !== 1)) continue; add(plays, playKey(x.market, x.side), { slate: g.key, p, hit: x.hit }); nPlays++; const q = x.implied ?? null; if (q > 0 && q < STEEP) add(pricedPlays, playKey(x.market, x.side), { slate: g.key, p, implied: q, books: x.books || 0, noVig: x.noVig ?? null, hit: x.hit }); }
    for (const r of g.rungs || []) {
      const p = r.raw ?? r.p; if (!Number.isFinite(p) || (r.hit !== 0 && r.hit !== 1)) continue;
      add(rungs, r.market, { slate: g.key, p, hit: r.hit }); nRungs++;
      if (twoSided(r)) { add(marketRungs, r.market, { slate: g.key, key: r.key, p, market: r.noVig, hit: r.hit, main: !!r.main }); continue; }
      const q = r.odds != null ? impliedProb(r.odds) : null; if (q > 0 && q < STEEP) add(pricedRungs, r.market, { slate: g.key, p, implied: q, books: r.books || 0, noVig: r.noVig ?? null, hit: r.hit });
    }
  }
  const market = spec ? Object.fromEntries([...marketRungs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, list]) => [k, marketReadChecked(list, spec.trust?.[k] ?? spec.trust?.default ?? 0)]).filter(([, f]) => f)) : null;
  const fits = (map) => Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, list]) => [k, fitChecked(list, nights)]).filter(([, f]) => f));
  const anchors = (map, stated) => Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, list]) => [k, anchorChecked(list, nights, stated[k] || null)]).filter(([, f]) => f));
  const readPlays = fits(plays); const readRungs = fits(rungs);
  return { at: meta.at || new Date().toISOString(), from: meta.from ?? nights[0] ?? null, to: meta.to ?? nights[nights.length - 1] ?? null, nights: nights.length, plays: nPlays, rungs: nRungs, reads: { plays: readPlays, rungs: readRungs, anchor: { plays: anchors(pricedPlays, readPlays), rungs: anchors(pricedRungs, readRungs) }, ...(market ? { market: { rungs: market } } : {}) }, opportunity: fitOpportunity(graded) };
}

export const OPP_GRID = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
export const OPP_MIN = 400;      // graded player-games a market's opportunity weight needs
/**
 * How far each market's projection should move toward his opportunity read (PropFinder's usage, rebound chances, potential
 * assists: board.js oppRatioOf), learned from the graded nights' predictor rows (`oppRatio`, `oppBase`, `actual`): the weight
 * on the grid with the smallest miss, kept only where it beats no weight on both halves of the nights (older and newer), so
 * one run of nights cannot switch it on. { market: { w, n, mae0, mae, halves: [[mae0, mae], [mae0, mae]] } }, markets with a
 * kept weight only.
 */
export function fitOpportunity(graded) {
  const by = new Map();
  for (const g of graded) for (const x of g.pred || []) {
    if (!(x.oppRatio > 0) || !(x.oppBase >= 0) || !Number.isFinite(x.actual)) continue;
    const list = by.get(x.market) || []; list.push({ slate: g.key || x.slate, b: x.oppBase, r: x.oppRatio, a: x.actual }); by.set(x.market, list);
  }
  const out = {};
  for (const [market, list] of [...by.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (list.length < OPP_MIN) continue;
    const mae = (rows, w) => rows.reduce((t, x) => t + Math.abs(x.b * (1 + w * (x.r - 1)) - x.a), 0) / rows.length;
    let best = 0; let bestMae = mae(list, 0);
    for (const w of OPP_GRID) { const m = mae(list, w); if (m < bestMae - 1e-9) { best = w; bestMae = m; } }
    if (!best) continue;
    const slates = [...new Set(list.map((x) => x.slate))].sort(); const cut = slates[Math.floor(slates.length / 2)];
    const halves = [list.filter((x) => x.slate < cut), list.filter((x) => x.slate >= cut)];
    if (halves.some((h) => !h.length || mae(h, best) >= mae(h, 0))) continue;
    out[market] = { w: best, n: list.length, mae0: r4(mae(list, 0)), mae: r4(bestMae), halves: halves.map((h) => [r4(mae(h, 0)), r4(mae(h, best))]) };
  }
  return out;
}

/** A stated chance through a fit the board applies (the stated chance itself otherwise). */
export function calibrated(fit, p) {
  if (p == null || !fit?.use) return p;
  return r3(calibrate(fit, p));
}

/** A play's printed chance: the book anchor at its price where that fit holds, else its market and side's fit. */
export const playChance = (cal, market, side, p, implied = null, price = {}) =>
  anchored(cal?.reads?.anchor?.plays?.[playKey(market, side)], p, implied, price) ?? calibrated(cal?.reads?.plays?.[playKey(market, side)], p);

/** The book anchor a market's priced rungs are printed through (ladderOf's `anchor`), or null. */
export const rungAnchor = (cal, market) => { const f = cal?.reads?.anchor?.rungs?.[market]; return f?.use ? f : null; };

/** The fit a market's rungs are printed through (ladderOf's `cal`), or null. */
export const rungFit = (cal, market) => { const f = cal?.reads?.rungs?.[market]; return f?.use ? f : null; };

/** What the board applies, for the panels' notes: the keys printed calibrated and the calibration's span. */
export function appliedOf(cal) {
  if (!cal?.reads) return null;
  const on = (reads) => Object.entries(reads || {}).filter(([, f]) => f?.use).map(([k]) => k);
  return { at: cal.at, from: cal.from, to: cal.to, nights: cal.nights, plays: on(cal.reads.plays), rungs: on(cal.reads.rungs), anchored: { plays: on(cal.reads.anchor?.plays), rungs: on(cal.reads.anchor?.rungs) }, checked: Object.values({ ...cal.reads.plays, ...cal.reads.rungs }).filter((f) => f?.check).length };
}

/** The panels' words for what the board prints calibrated (`board.calibration`, appliedOf + the fits). */
export function calibrationNote(c) {
  if (!c) return '';
  const n = (list) => list?.length || 0;
  const span = c.from && c.to ? `${c.nights} graded night${c.nights === 1 ? '' : 's'}, ${c.from} to ${c.to}` : `${c.nights} graded nights`;
  return `The chances are printed calibrated to what the same stated chance has landed on this season's ${span}: ${n(c.plays)} play market${n(c.plays) === 1 ? '' : 's'} and ${n(c.rungs)} ladder${n(c.rungs) === 1 ? '' : 's'}, each fit applied only after it beat the stated chance on the last ${CHECK_NIGHTS} nights it never saw. Hover a chance for the figure as stated.`;
}

/** The hover's words for a chance printed calibrated: the figure as the board stated it. */
export const asStated = (raw) => (raw == null ? '' : ` · ${Math.round(raw * 100)}% as the model states it, before the calibration`);

/** Whether two calibrations say the same (a stored one is never rewritten unchanged: a write drops the store's builds). */
// The reliability without its timestamp: reliabilityOf stamps every fresh copy with the time it was built.
const relOf = (r) => { if (!r) return null; const { at: _at, ...rest } = r; return rest; };
export const sameCalibration = (a, b) => !!a && !!b && a.nights === b.nights && a.plays === b.plays && a.rungs === b.rungs && JSON.stringify(a.reads) === JSON.stringify(b.reads) && JSON.stringify(relOf(a.reliability)) === JSON.stringify(relOf(b.reliability)) && JSON.stringify(a.opportunity ?? {}) === JSON.stringify(b.opportunity ?? {});
