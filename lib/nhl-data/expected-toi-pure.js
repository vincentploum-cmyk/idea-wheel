// The card's side of lib/nhl-data/expected-toi.js, without the model's bundle behind it. Pure.

/** Tonight's figure off the read: the slot's position group and line, or null when the lineup gives him no line. */
export function expectedToiAt(read, pos, line) {
  const n = Math.round(Number(line));
  if (!read?.byLine || !pos || !(n >= 1)) return null;
  const key = pos === 'D' ? `D${Math.min(3, n)}` : `F${Math.min(4, n)}`;
  return { toi: read.byLine[key], key };
}

const n1 = (v) => Number(v).toFixed(1);
const signed = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}`;

/** The figure's hover: what it starts from and what tonight moves, in minutes. */
export function expectedToiText(read, at) {
  if (!at) return 'Projected minutes tonight: needs his line in tonight’s lineup';
  const { base, short } = read.parts[at.key]; const pp = read.pp;
  const out = [`${n1(base)} on ${at.key[0] === 'D' ? 'pair' : 'line'} ${at.key[1]} (recent games ${n1(read.recent)}${read.usualLine != null ? `, last 5 on line ${n1(read.usualLine)}` : ''})`];
  if (Math.abs(short) >= 0.05) out.push(`${signed(short)} ${short > 0 ? 'regulars out, more minutes to share' : 'a fuller lineup than usual'}`);
  if (Math.abs(pp.role) >= 0.05) out.push(`${signed(pp.role)} power play: ${pp.unit ? `unit ${pp.unit}` : 'no unit'} tonight, ${pp.role > 0 ? 'up' : 'down'} from his last games`);
  if (Math.abs(pp.extra) >= 0.05) out.push(`${signed(pp.extra)} for ${n1(pp.expected)} power plays against a usual ${n1(pp.usual)}`);
  return `Projected minutes tonight: ${out.join(' · ')}`;
}
