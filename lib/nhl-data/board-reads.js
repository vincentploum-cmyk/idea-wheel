// One number per skater across the site (Vincent, 2026-10-31: "how can I trust our website if I see these
// conflicts" — the Model tab's dashboard said McDavid 61% for a goal and Draisaitl 56% for 4+ shots while Best
// bets, on the same page, said 30% and 36%: the dashboard printed the run's own figures as stated, Best bets the
// board's — the study's goal read since 2026-10-27, every chance calibrated since 2026-10-30). The board's read
// of every skater (`buildPicks(date, { withSkaters: true })`, the shuffle's payload) is keyed by the model's own
// key here so the Model tab's rows, the rinks' chips and plays strips and the first-goal board can print the
// figure Best bets prints, the run's own kept beside it as `run` for the hovers. The model's math is untouched:
// the run's rows are saved as the run computed them; only what is printed moves.
// Pure: the Model tab (a client bundle) overlays its rows with it.
import { poissonAtLeast, tailAtLeast, fairOdds } from './picks-pure';
import { impliedProb } from '../nfl/odds';
import { isDfsBook } from './prop-lines';
import { calibratedChance } from './calibration-pure';
import { modelKey } from './model-key';

const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const cap = (v, lim) => (v == null ? null : lim == null ? v : Math.min(v, lim));

/**
 * A skater's chance at a height off his λ: through the board's calibration when the payload carries one (the
 * figure the shuffle prints at that height), else the Poisson tail; never above the chance one height lower.
 */
export function chanceAt(fits, stat, lam, height, below) {
  if (!(lam > 0)) return 0;
  const p = fits ? calibratedChance(fits, stat, lam, height) : tailAtLeast(stat, lam, height);
  return cap(r2(p), below);
}

/**
 * The board's reads from the picks payload built with every skater (`g.all` on `buildPicks(…, { withSkaters: true })`,
 * `g.skaters` on the shuffle's): { [modelKey]: { id, name, team, opp, lamS, lamG, p2, p3, p4, p5, p1g, p2g, p3g, raw,
 * calibrated, source } }. `p2` … `p1g` are the board's own figures (calibrated where the board is); `p5` and `p2g`
 * are read off the same λ through the same calibration, so the Model tab's 5+ and 2+ goal columns print what the
 * shuffle prints at those heights. `raw` holds the figures as stated when the board is calibrated. Null without games.
 */
export function boardReadsOf(payload) {
  if (!payload?.games?.length) return null;
  const fits = payload.calibration?.fits || null;
  const reads = {};
  for (const g of payload.games) {
    for (const row of g.all || g.skaters || []) {
      if (!row?.key) continue;
      const ch = row.chances || {};
      const lamS = row.lamS > 0 ? row.lamS : null; const lamG = row.lamG >= 0 ? row.lamG : null;
      const p2 = r2(ch.p2); const p3 = r2(ch.p3); const p4 = r2(ch.p4); const p1g = r2(ch.p1g);
      const raw = ch.raw ? {
        p2: r2(ch.raw.p2), p3: r2(ch.raw.p3), p4: r2(ch.raw.p4), p1g: r2(ch.raw.p1g),
        p5: lamS ? cap(r2(tailAtLeast('sog', lamS, 5)), r2(ch.raw.p4)) : null, p2g: lamG != null ? cap(r2(poissonAtLeast(lamG, 2)), r2(ch.raw.p1g)) : null,
      } : null;
      if (raw) raw.p3g = lamG != null ? cap(r2(poissonAtLeast(lamG, 3)), raw.p2g) : null;
      // 2+ and 3+ goals off the same λ and calibration, so the Model tab's 3G never prints the run's beside the board's 1G / 2G.
      const p2g = lamG != null ? chanceAt(fits, 'g', lamG, 2, p1g) : null;
      reads[row.key] = {
        id: row.id ?? null, name: row.name, team: row.team, opp: row.opp ?? null,
        lamS, lamG,
        p2, p3, p4, p5: lamS ? chanceAt(fits, 'sog', lamS, 5, p4) : null,
        p1g, p2g, p3g: lamG != null ? chanceAt(fits, 'g', lamG, 3, p2g) : null,
        raw, calibrated: ch.calibrated || null, source: row.source || payload.source || null,
        // The watch tags (PP boost and the moves: tags-pure.js), for the rink's chips.
        tags: row.tags || null,
      };
    }
  }
  return Object.keys(reads).length ? reads : null;
}

/** What the reads payload says about itself, for the heads and notes: the run, the calibration, how many skaters it covers. */
export function boardReadsMeta(payload, reads) {
  if (!payload) return null;
  return {
    date: payload.date || null, source: payload.source || null, modelRun: payload.modelRun || null,
    studyWeight: payload.studyWeight ?? null, studyWeightGoals: payload.studyWeightGoals ?? null,
    calibration: payload.calibration ? { read: payload.calibration.read, games: payload.calibration.games ?? null, from: payload.calibration.from ?? null, to: payload.calibration.to ?? null, at: payload.calibration.at ?? null } : null,
    skaters: reads ? Object.keys(reads).length : 0,
  };
}

/**
 * A slate skater's compact model object (`indexModelRows`) with the board's read printed over it: λ shots and goals
 * and every chance the rink reads (2+ … 5+ SOG, 1+ / 2+ G) are the board's; the run's own stay under `run`; the
 * gate, the attack score, the line and the flame — the run's selection inputs — stay the run's. A skater the run has
 * no row for (Brady Tkachuk, 2026-12-26: on the rink, off the run) carries the board's figures alone, `run` null.
 */
export function withBoardModel(model, read) {
  if (!read) return model;
  if (!model) {
    if (!(read.lamS > 0)) return model;
    return {
      sog: read.lamS, g: read.lamG ?? null,
      p2s: read.p2 ?? null, p3s: read.p3 ?? null, p4s: read.p4 ?? null, p5s: read.p5 ?? null, p1g: read.p1g ?? null, p2g: read.p2g ?? null,
      board: { calibrated: read.calibrated || null, source: read.source || null }, run: null,
    };
  }
  return {
    ...model,
    sog: read.lamS ?? model.sog, g: read.lamG ?? model.g,
    p2s: read.p2 ?? model.p2s, p3s: read.p3 ?? model.p3s, p4s: read.p4 ?? model.p4s, p5s: read.p5 ?? model.p5s,
    p1g: read.p1g ?? model.p1g, p2g: read.p2g ?? model.p2g,
    board: { calibrated: read.calibrated || null, source: read.source || null },
    run: model.run || { sog: model.sog ?? null, g: model.g ?? null, p2s: model.p2s ?? null, p3s: model.p3s ?? null, p4s: model.p4s ?? null, p5s: model.p5s ?? null, p1g: model.p1g ?? null, p2g: model.p2g ?? null },
  };
}

/**
 * The Model tab's result rows with the board's read printed over them: λ shots / goals, 2+ … 5+ SOG and 1+ / 2+ G
 * are the board's figures for every row the reads cover (keyed by team + name, any spelling of the team), the
 * run's own kept under `run`; a row the board has no read for (a skater not dressed tonight) stays as the run
 * stated it, marked `board: null`. The rows come back as they were when there are no reads.
 */
export function withBoardRows(rows, reads) {
  if (!Array.isArray(rows) || !reads) return rows;
  return rows.map((r) => {
    if (!r?.name) return r;
    const read = reads[modelKey(r.team, r.name)];
    if (!read) return r.board === undefined ? { ...r, board: null } : r;
    const run = r.run || { lambdaS: r.lambdaS ?? null, lambdaG: r.lambdaG ?? null, p2s: r.p2s ?? null, p3s: r.p3s ?? null, p4s: r.p4s ?? null, p5s: r.p5s ?? null, p1g: r.p1g ?? null, p2g: r.p2g ?? null, p3g: r.p3g ?? null };
    return {
      ...r,
      lambdaS: read.lamS ?? run.lambdaS, lambdaG: read.lamG ?? run.lambdaG,
      p2s: read.p2 ?? run.p2s, p3s: read.p3 ?? run.p3s, p4s: read.p4 ?? run.p4s, p5s: read.p5 ?? run.p5s,
      p1g: read.p1g ?? run.p1g, p2g: read.p2g ?? run.p2g, p3g: read.p3g ?? run.p3g,
      board: { calibrated: read.calibrated || null, source: read.source || null },
      run,
    };
  });
}

/** How many of the rows carry the board's read, for the head note. */
export function boardCoverage(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return { rows: list.length, read: list.filter((r) => r?.board).length };
}

// The best plays above each rink (Vincent, 2026-12-14: "Above each rink, I need to see the best shots plays and best goal
// plays when switching the toggle from shots to goals", then "I need best 3+ shots and best 4+ shots displayed"). Each
// side's skaters by the board's chance as Best bets prints it (the calibrated 3+ and 4+ SOG for shots, 1+ G for goals),
// the likeliest first, three of each; each with the odds its chance is worth (`fair`) and the book's price on the same
// bet: the o2.5 rung for 3+, the o3.5 rung for 4+ (FanDuel's price first, prop-lines.js PREFERRED_BOOK, else the best
// book's), the anytime price for a goal (a pick'em product's figure is no price). `edge` is
// the board's chance minus the price's; `value` when it is BEST_PLAYS.value or more (the plays that beat the price by 3+
// points paid on the book audit of 2026-12-14; under it they lost).
export const BEST_PLAYS = { n: 3, value: 0.03 };
const r3 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000);

// A line's sportsbook price: its own when a sportsbook's, else the best sportsbook's among its `prices`; a pick'em
// product's figure is none (Vincent, 2026-12-15: PrizePicks' "over 2 at -137" is no price a book offers).
const bookPrice = (x) => {
  if (!isDfsBook(x.book)) return { odds: x.odds, book: x.book || null };
  const alt = (x.prices || []).find((q) => q?.odds != null && !isDfsBook(q.book));
  return alt ? { odds: alt.odds, book: alt.book || null } : null;
};

/** The book's over price on a skater's `min`+ shots (the o(min - 0.5) rung) from his `book` read: { odds, book } or null. */
export function priceAtShots(book, min) {
  const sog = book?.sog;
  if (!sog) return null;
  const line = min - 0.5;
  const rung = (sog.lines || []).find((r) => Number(r?.line) === line && r.odds != null);
  if (rung) return bookPrice(rung);
  return Number(sog.line) === line && sog.odds != null ? bookPrice(sog) : null;
}

/**
 * A skater's `min`+ shots against the book (Best bets' Book 3+ / Book 4+, Vincent 2026-12-15: "Will I see the shot's
 * edges per game on the best bet view?"): the o(min - 0.5) price as `priceAtShots` reads it, what it implies, and the
 * edge = `p` (the board's chance at `min`, as the table prints it) minus that. { odds, book, implied, edge } or null.
 */
export function shotsPriceRead(book, min, p) {
  const price = priceAtShots(book, min);
  if (!price) return null;
  const implied = r3(impliedProb(price.odds));
  return { ...price, implied, edge: p != null && implied != null ? r3(p - implied) : null };
}

// The books by the short names the plays print (FD +122): the strip above the rinks and Best bets' Book cells.
const BOOK_SHORT = [[/fan\s*duel/i, 'FD'], [/draft\s*kings/i, 'DK'], [/mgm/i, 'MGM'], [/caesars/i, 'CZR'], [/fanatics/i, 'Fanatics'], [/bet\s*365/i, '365'], [/rivers/i, 'BR'], [/espn/i, 'ESPN']];
export const bookShort = (b) => { const s = String(b || ''); const hit = BOOK_SHORT.find(([re]) => re.test(s)); return hit ? hit[1] : s; };

/** The book's anytime-goal price from his `book` read: { odds, book } or null (a pick'em product's figure is none). */
function priceToScore(book) {
  const g = book?.goal;
  return g && !g.dfs && g.odds != null ? { odds: g.odds, book: g.book || null } : null;
}

function play(row, kind, min, p, price) {
  const implied = price ? r3(impliedProb(price.odds)) : null;
  const edge = implied != null ? r3(p - implied) : null;
  const goals = kind === 'goals';
  return {
    id: row.id ?? null, name: row.name, team: row.team, opp: row.opp ?? null, pos: row.pos, line: row.line ?? null,
    kind, market: goals ? `${min}+ G` : `${min}+ SOG`, stat: goals ? 'g' : 'sog', min,
    prob: p, fair: fairOdds(p), odds: price?.odds ?? null, book: price?.book || null, implied, edge,
    value: edge != null && edge >= BEST_PLAYS.value - 1e-9,
    heat: row.heat || null, oppPos: row.oppPos || null, spot: row.spot ?? null,
  };
}

/**
 * One side's best plays from the board's rows for its skaters (`g.all` on `buildPicks(…, { withSkaters: true })`):
 * { shots (3+ SOG), shots4 (4+ SOG), goals (1+ G) }, `n` each, the likeliest first. Rows without the chance are left out.
 */
export function bestPlaysOf(rows, n = BEST_PLAYS.n) {
  const list = (rows || []).filter((r) => r?.name && r.chances);
  const top = (key, lam) => list.filter((r) => r.chances[key] > 0).sort((a, b) => b.chances[key] - a.chances[key] || (b[lam] || 0) - (a[lam] || 0)).slice(0, n);
  return {
    shots: top('p3', 'lamS').map((r) => play(r, 'shots', 3, r.chances.p3, priceAtShots(r.book, 3))),
    shots4: top('p4', 'lamS').map((r) => play(r, 'shots', 4, r.chances.p4, priceAtShots(r.book, 4))),
    goals: top('p1g', 'lamG').map((r) => play(r, 'goals', 1, r.chances.p1g, priceToScore(r.book))),
  };
}

/** Every side's best plays off the picks payload built with every skater: { [gameId]: { [team]: { shots, goals } } }. */
export function bestPlaysBySide(payload, n = BEST_PLAYS.n) {
  const out = {};
  for (const g of payload?.games || []) {
    const rows = g.all || g.skaters || [];
    if (!Array.isArray(rows) || !rows.length) continue;
    const teams = [...new Set(rows.map((r) => r?.team).filter(Boolean))];
    out[g.id] = Object.fromEntries(teams.map((t) => [t, bestPlaysOf(rows.filter((r) => r?.team === t), n)]));
  }
  return out;
}
