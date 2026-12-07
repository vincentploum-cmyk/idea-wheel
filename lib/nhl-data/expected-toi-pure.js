// The card's side of lib/nhl-data/expected-toi.js, without the model's bundle behind it. Pure.

/** Tonight's figure off the read: the slot's position group and line, or null when the lineup gives him no line. */
export function expectedToiAt(read, pos, line) {
  const n = Math.round(Number(line));
  if (!read?.byLine || !pos || !(n >= 1)) return null;
  const key = pos === 'D' ? `D${Math.min(3, n)}` : `F${Math.min(4, n)}`;
  return { toi: read.byLine[key], key };
}
