// The player card's "Tonight" strip (Vincent, 2026-12-07: "I need to see the % and the odds for 1 goal, 2 goals,
// 3 shots, 4 shots, 5 shots"): the five heights with the chance Best bets prints for him (the board's read,
// board-reads.js: `p1g`, `p2g`, `p3`, `p4`, `p5`) and the book's price on the same line off the stored pull
// (skater-props.js: the anytime price and the goals ladder at 1.5, the shots ladder at 2.5 / 3.5 / 4.5; the price is
// FanDuel's when FanDuel prices the line, else the best book's, the book named). Pure.
import { impliedProb, fairOdds } from '../nfl/odds';
import { scoreOf } from './tonight-score';

// [key, label, the card's market tab, the line, the read's field]
export const CARD_HEIGHTS = [
  ['g1', '1+ G', 'goals', 0.5, 'p1g'],
  ['g2', '2+ G', 'goals', 1.5, 'p2g'],
  ['s3', '3+ SOG', 'shots', 2.5, 'p3'],
  ['s4', '4+ SOG', 'shots', 3.5, 'p4'],
  ['s5', '5+ SOG', 'shots', 4.5, 'p5'],
];

/**
 * The shots tile the card washes green (Vincent, 2026-12-12: "mark the one in green that is the most likely for
 * shots … as a pick to take? Above 60%?"): the highest shots height whose chance is 60% or more. Graded on the board's
 * reads Oct 10 – Dec 11 (14,278 skater-nights): the printed chance lands as stated (3+ at 60-70% hit 61%, 70%+ 74%),
 * and the 60% rule landed 63% over 356 picks, nearly all 3+ (4+ cleared it once).
 */
export const SHOT_PICK_MIN = 0.6;

/** The key of the shots row to mark ('s3' | 's4' | 's5'), or null when no shots height reaches SHOT_PICK_MIN. */
export function shotPickKey(rows) {
  let key = null;
  for (const r of rows || []) if (r.market === 'shots' && r.p != null && r.p >= SHOT_PICK_MIN) key = r.key;
  return key;
}

const r3 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000);

/**
 * `read` is the skater's entry of `boardReadsOf`, `prop` his `skaterPropFor` ({ sog, goal }); either may be missing.
 * { rows: [{ key, label, market, line, p, score, fair, odds, book, implied, edge }], calibrated, source } or null when neither
 * says anything. `fair` is the least price the chance is worth taking at (its break-even American price: 39% → "+156",
 * Vincent, 2026-12-07: "I need to know the minimum odds that 39% represents"); `edge` is the chance less the price's implied chance (the vig left in), null without both.
 */
export function playerOdds(read, prop) {
  const rows = CARD_HEIGHTS.map(([key, label, market, line, field]) => {
    const ladder = (market === 'goals' ? prop?.goal : prop?.sog)?.lines || [];
    const at = ladder.find((l) => l.line === line && l.odds != null) || null;
    const p = r3(read?.[field]);
    const implied = at ? r3(impliedProb(at.odds)) : null;
    return { key, label, market, line, p, score: scoreOf(p, field), fair: p > 0 && p < 1 ? fairOdds(p) : null, odds: at?.odds ?? null, book: at?.book || null, implied, edge: p != null && implied != null ? r3(p - implied) : null };
  });
  if (!rows.some((r) => r.p != null || r.odds != null)) return null;
  return { rows, calibrated: read?.calibrated || null, source: read?.source || null };
}

/** The skater's read among the board's: by his NHL id, else by the model's key. */
export function readFor(reads, { id, key }) {
  if (!reads) return null;
  return Object.values(reads).find((r) => r.id != null && r.id === id) || reads[key] || null;
}
