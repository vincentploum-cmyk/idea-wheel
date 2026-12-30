// The rink chip's ICF line (Vincent, 2026-12-30: "display the icf in the player's card on the rink and let it change based
// on the toggle"): a skater's own shot attempts a game over the window picked above the rink. Descriptive: no number reads it.
// Pure, so the browser can import it.

const r1 = (v) => Math.round(v * 10) / 10;
const avg = (games) => (games.length ? { v: r1(games.reduce((s, g) => s + (Number(g.icf) || 0), 0) / games.length), n: games.length } : null);

/**
 * His ICF a game per window, from his stored games before tonight, oldest first: `cur` this season's, `prev` last regular
 * season's. The rolling and venue windows read this season only (no skater rate reaches into last season); last season is
 * its own tab, and the head-to-head windows are his stored meetings with `opp` from both, as the ice's are. A venue is his
 * own. { year, windows: { [key]: { v, n } | null } }, `n` the games behind the figure; null without a game.
 */
export function icfWindows(cur, prev, { year, opp } = {}) {
  const now = cur || []; const last = prev || [];
  if (!now.length && !last.length) return null;
  const at = (games, venue) => games.filter((g) => g.venue === venue);
  const met = [...last, ...now].filter((g) => g.opp === opp);
  return {
    year,
    windows: {
      [`season-${year}`]: avg(now), [`season-${year - 1}`]: avg(last),
      l5: avg(now.slice(-5)), l10: avg(now.slice(-10)), l15: avg(now.slice(-15)),
      home: avg(at(now, 'H')), away: avg(at(now, 'A')),
      l5home: avg(at(now, 'H').slice(-5)), l5away: avg(at(now, 'A').slice(-5)),
      h2hhome: avg(at(met, 'H')), h2haway: avg(at(met, 'A')),
    },
  };
}

const WORDS = {
  l5: 'his last 5 games', l10: 'his last 10 games', l15: 'his last 15 games', home: 'his home games this season', away: 'his road games this season',
  l5home: 'his last 5 home games', l5away: 'his last 5 road games', h2hhome: 'his home games against this opponent, this season and last', h2haway: 'his road games against this opponent, this season and last',
};
/** The chip's read at the picked window (`key`, `label` as the toggle prints it): { value, label, text }. Null when the slate carries no ICF for him. */
export function icfAt(icf, key, label) {
  if (!icf?.windows || !key) return null;
  const w = icf.windows[key] || null;
  const words = WORDS[key] || `the ${label} season`;
  return { value: w ? w.v.toFixed(1) : '–', label, text: w ? `${w.v.toFixed(1)} ICF (shot attempts) a game over ${words}, ${w.n} GP` : `no stored game in ${words}` };
}
