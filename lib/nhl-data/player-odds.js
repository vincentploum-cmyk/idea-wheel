// The player card's "Tonight" strip (Vincent, 2026-12-07: "I need to see the % and the odds for 1 goal, 2 goals,
// 3 shots, 4 shots, 5 shots"): the five heights with the chance Best bets prints for him (the board's read,
// board-reads.js: `p1g`, `p2g`, `p3`, `p4`, `p5`) and the book's price on the same line off the stored pull
// (skater-props.js: the anytime price and the goals ladder at 1.5, the shots ladder at 2.5 / 3.5 / 4.5; the price is
// FanDuel's when FanDuel prices the line, else the best book's, the book named). Pure.
import { impliedProb, fairOdds } from '../nfl/odds';
import { callOf } from './tonight-call';

// [key, label, the card's market tab, the line, the read's field]
export const CARD_HEIGHTS = [
  ['g1', '1+ G', 'goals', 0.5, 'p1g'],
  ['g2', '2+ G', 'goals', 1.5, 'p2g'],
  ['s3', '3+ SOG', 'shots', 2.5, 'p3'],
  ['s4', '4+ SOG', 'shots', 3.5, 'p4'],
  ['s5', '5+ SOG', 'shots', 4.5, 'p5'],
];

/**
 * The shots tile the card washes green: a Strong 3+ (`callOf`, tonight-call.js) and nothing else, never a Lean (Vincent,
 * 2026-12-28: "Lean should not be marked green"; until then the highest shots height at 60% or more). 's3', or null.
 */
export function shotPickKey(rows) {
  return (rows || []).find((r) => r.market === 'shots' && r.call === 'Strong')?.key || null;
}

const r3 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000);

/**
 * `read` is the skater's entry of `boardReadsOf`, `prop` his `skaterPropFor` ({ sog, goal }); either may be missing.
 * { rows: [{ key, label, market, line, p, call, fair, odds, book, implied, edge }], calibrated, source } or null when neither
 * says anything. `fair` is the least price the chance is worth taking at (its break-even American price: 39% → "+156",
 * Vincent, 2026-12-07: "I need to know the minimum odds that 39% represents"); `edge` is the chance less the price's implied chance (the vig left in), null without both.
 */
export function playerOdds(read, prop) {
  const rows = CARD_HEIGHTS.map(([key, label, market, line, field]) => {
    const ladder = (market === 'goals' ? prop?.goal : prop?.sog)?.lines || [];
    const at = ladder.find((l) => l.line === line && l.odds != null) || null;
    const p = r3(read?.[field]);
    const implied = at ? r3(impliedProb(at.odds)) : null;
    return { key, label, market, line, p, call: callOf(p, field), fair: p > 0 && p < 1 ? fairOdds(p) : null, odds: at?.odds ?? null, book: at?.book || null, implied, edge: p != null && implied != null ? r3(p - implied) : null };
  });
  if (!rows.some((r) => r.p != null || r.odds != null)) return null;
  return { rows, calibrated: read?.calibrated || null, source: read?.source || null };
}

/** The skater's read among the board's: by his NHL id, else by the model's key. */
export function readFor(reads, { id, key }) {
  if (!reads) return null;
  return Object.values(reads).find((r) => r.id != null && r.id === id) || reads[key] || null;
}
