// The three checks on Best bets' Soft spots (Vincent, 2026-12-31: "combine it with the own icf of the player and the
// player's line to determine the nr of shots he can get tonight", in "a simple filter format", then "Upgrade Soft spots"):
// his own ICF (shot attempts) a game this season, his line, and the ICF tonight's opponent allows his position a game this
// season, from the stored box scores. A filter only: no chance and no expected shots on the board moves with it.
// Pure, so the browser can import it.

/** ICF allowed a game to the position from which it counts as soft (3+ shots by a skater there: C 75 against 67%, LW 71 / 64, RW 78 / 67, D 70 / 62; Nov 1 - Dec 30 2026). */
export const ALLOWED_ICF = { C: 14, LW: 13, RW: 14, D: 19 };
/** His own season ICF, and the last line (pair) that counts. */
export const OWN_ICF = { F: 5, D: 6 };
export const CHECK_LINE = { F: 2, D: 1 };
/** Games behind each figure before it can pass: his own, the opponent's. As in the study. */
export const CHECK_GAMES = { own: 8, opp: 10 };

const r1 = (v) => Math.round(v * 10) / 10;
const group = (pos) => (pos === 'D' ? 'D' : 'F');

/** ICF each team allowed each position a game over `rows` (this season's before the slate): { [team]: { [pos]: { v, n } } }. */
export function icfAllowed(rows) {
  const by = {};
  for (const r of rows || []) {
    if (!r.opp || !r.gameId || !(r.pos in ALLOWED_ICF)) continue;
    const games = ((by[r.opp] ||= {})[r.pos] ||= {});
    games[r.gameId] = (games[r.gameId] || 0) + (Number(r.icf) || 0);
  }
  return Object.fromEntries(Object.entries(by).map(([team, pos]) => [team, Object.fromEntries(Object.entries(pos).map(([p, games]) => {
    const list = Object.values(games);
    return [p, { v: r1(list.reduce((s, v) => s + v, 0) / list.length), n: list.length }];
  }))]));
}

/**
 * A skater through the checks: { own, line, opp: { value, n, bar, ok }, pass, text }. `icf` is the slate's windows for him
 * (own-icf.js), `allowed` icfAllowed's book. Figures are compared as printed, one decimal. A missing figure never passes.
 */
export function shotChecks({ pos, line, opp }, icf, allowed) {
  const bar = ALLOWED_ICF[pos];
  if (bar == null) return null;
  const g = group(pos);
  const mine = icf?.windows?.[`season-${icf.year}`] || null;
  const theirs = allowed?.[opp]?.[pos] || null;
  const own = !!mine && mine.n >= CHECK_GAMES.own && mine.v >= OWN_ICF[g];
  const onLine = line != null && Number(line) >= 1 && Number(line) <= CHECK_LINE[g];
  const soft = !!theirs && theirs.n >= CHECK_GAMES.opp && theirs.v >= bar;
  const mark = (ok) => (ok ? 'passes' : 'misses');
  const text = [
    `His ICF ${mine ? mine.v.toFixed(1) : '–'} (${OWN_ICF[g]}+): ${mark(own)}`,
    `${g === 'D' ? 'Pair' : 'Line'} ${line ?? '–'} (${g === 'D' ? 'top pair' : '1 or 2'}): ${mark(onLine)}`,
    `${opp} allows ${pos} ${theirs ? theirs.v.toFixed(1) : '–'} ICF a game this season (${bar}+): ${mark(soft)}`,
  ].join(' · ');
  return { own, line: onLine, opp: { value: theirs?.v ?? null, n: theirs?.n ?? 0, bar, ok: soft }, pass: own && onLine && soft, text };
}

/** The slate's skaters who pass all three, top-five spot or not, the board's 3+ chance first. */
export const passesAllThree = (cands) => (cands || [])
  .filter((c) => c?.p3 != null && c.shotChecks?.pass)
  .sort((a, b) => b.p3 - a.p3 || (b.lamS || 0) - (a.lamS || 0));
