// His minutes by scenario (Vincent, 2026-12-07, of Aday Mara's 26 minutes at 20 said: "we need to be better at predicting
// minutes like this. Look at the past, think of scenarios"; docs/audits/2026-12-07-nba-minutes-scenarios.md). Pure.
//
// The board's minutes (his recent ones, the lineup's for a role that changed) miss in ways the night's scenario names:
// a player back from an absence is eased in, a short-handed team stretches its bench, a full one shortens it, a
// rotation player of his group newly out hands him minutes and one back takes them, a heavy favourite rests its
// starters, a 35-minute starter rarely gets them. `scenarioMinutes` adds those to the board's figure: least squares on the
// board's own miss over 2025-26 and 2026-27 (21,859 player-games; the coefficients are the cocktail's `scenario.w`).

const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** A player's group for "who takes whose minutes": the bigs (a centre, or a forward who rebounds like one), guards, wings. */
export function groupOf(pos, rebPerMin = 0) {
  const p = String(pos || '').toUpperCase();
  if (p === 'C' || ((p === 'F' || p === 'PF' || p === 'SF') && rebPerMin >= 0.22)) return 'B';
  return p === 'G' || p === 'PG' || p === 'SG' ? 'G' : 'W';
}

/** "CLE -3.5" (the scoreboard's line) as the team's own spread: −3.5 for CLE, +3.5 for the other side; null unread. */
export function spreadFor(details, team, aliases = []) {
  const m = String(details || '').match(/^([A-Za-z]+)\s+([+-]?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const fav = m[1].toUpperCase(); const n = Number(m[2]);
  return fav === String(team).toUpperCase() || aliases.map((a) => String(a).toUpperCase()).includes(fav) ? n : -n;
}

/**
 * The scenario's read of his minutes.
 *   f: { minutes (the board's tonight), start (in tonight's five, or his usual role without one), missed (the team's games
 *        since his last), dressed (the rotation players who play tonight), newSame / retSame (the decayed minutes of his
 *        group's rotation players newly out / back tonight), b2b, spread (his team's), last, dec (his last game and his
 *        decayed minutes) }
 *   S: the cocktail's `scenario` { w, stats (the parts the projection follows, all when absent), center (their average), clip, rotation }
 * → { tonight, before, delta, rel, parts: [[name, minutes]] } — `tonight` the corrected minutes, `rel` the move the
 * projection follows (the correction less its average, `center`: the board's stats are level at the board's minutes), or
 * null without the board's minutes.
 */
export function scenarioMinutes(f, S) {
  if (!S?.w || !(f?.minutes > 0)) return null;
  const w = S.w; const bench = !f.start; const side = bench ? 'b' : 's';
  const parts = [];
  const raw = [];
  const add = (name, v) => { if (v) { parts.push([name, r1(v)]); raw.push([name, v]); } return v || 0; };
  let d = w.a || 0;
  if (bench) d += w.bench || 0;
  d += (w.hi || 0) * Math.max(0, f.minutes - 30);
  if (f.last != null && f.dec != null) d += (w.lastd || 0) * clip(f.last - f.dec, -12, 12);
  const missed = f.missed || 0;
  // `back` = his first game after three or more missed (the one the projection follows), `rest` = after one or two.
  d += add(missed >= 3 ? 'back' : 'rest', missed >= 10 ? w.back10 : missed >= 3 ? w.back3 : missed >= 1 ? w.back1 : 0);
  if (f.dressed != null) {
    d += add('short', (w[`short_${side}`] || 0) * clip(9 - f.dressed, 0, 4));
    d += add('deep', (w[`deep_${side}`] || 0) * clip(f.dressed - 9, 0, 3));
  }
  d += add('out', (w[`newSame_${side}`] || 0) * Math.min(60, f.newSame || 0) / 10);
  d += add('returns', (w[`retSame_${side}`] || 0) * Math.min(60, f.retSame || 0) / 10);
  if (f.b2b && f.minutes >= 32) d += add('b2b', w.b2b_hi || 0);
  if (f.spread != null) {
    if (f.spread <= -10 && !bench) d += add('favourite', w.fav10_s || 0);
    if (f.spread >= 10) d += add('underdog', w[`dog10_${side}`] || 0);
  }
  const [lo, hi] = S.clip || [0.7, 1.4];
  const tonight = Math.max(0, f.minutes + d);
  // The projection follows the parts the cocktail names (`stats`; the board's stats are level at its own minutes, and its
  // out read already lifts the teammates of a player out), less their average (`center`).
  const moved = raw.filter(([name]) => !S.stats || S.stats.includes(name)).reduce((a, [, v]) => a + v, 0);
  return { tonight: r1(tonight), before: r1(f.minutes), delta: r1(d), rel: r3(clip((f.minutes + moved - (S.center || 0)) / f.minutes, lo, hi)), parts };
}

/**
 * His position group's absences (the cocktail's `groupOut` { cap, per: { hisGroup: { theirGroup: { stat: share } } } }): the
 * factor a stat takes for the rotation players out tonight, `out` = { B, G, W } counts (himself aside), each group to `cap`
 * players. 1 + share × count, summed over the groups; null when nothing moves. docs/audits/2026-12-07-nba-blowups.md.
 */
export function groupOutFactor(group, out, stat, GO) {
  if (!GO?.per || !group || !out) return null;
  let f = 1;
  for (const [g, c] of Object.entries(out)) f += (GO.per[group]?.[g]?.[stat] || 0) * Math.min(c, GO.cap ?? 3);
  return f === 1 ? null : Math.round(f * 1000) / 1000;
}

const GROUP_WORD = { B: ['big', 'bigs'], G: ['guard', 'guards'], W: ['wing', 'wings'] };
/** The groups out in words: "3 bigs out" / "a guard and 2 bigs out". */
export function groupOutWords(out) {
  const parts = Object.entries(out || {}).filter(([g, c]) => c > 0 && GROUP_WORD[g]).map(([g, c]) => (c === 1 ? `a ${GROUP_WORD[g][0]}` : `${c} ${GROUP_WORD[g][1]}`));
  return parts.length ? `${parts.join(' and ')} out` : '';
}
