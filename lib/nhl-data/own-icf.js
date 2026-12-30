// The rink chip's ICF (Vincent, 2026-12-30: "display the icf in the player's card on the rink and let it change based on the
// toggle", then, on the window study, his season average whatever the tab with an arrow when the picked window is 30%+ off
// it): a skater's own shot attempts a game. Descriptive: no number reads it.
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
/** The arrow: a window of MIN_GAMES+ games this far from his season average (30%). */
export const ICF_MOVE = { up: 1.3, down: 0.7, minGames: 5 };
/**
 * The season ICF at which a skater on that line reaches 3+ shots half the time (a logistic fit per line, 14,907 skater-games
 * of 10+ GP, Oct 19 - Dec 28 2026). A line has a bar only where its skaters above it did it half the time on 100+ games:
 * line 1 58% of 513, line 2 62% of 334, pair 1 60% of 104. Line 3 (36% of 28), line 4 (11 games), pairs 2 and 3 (23 and 1) have none.
 */
export const ICF_BARS = { F1: 5.6, F2: 5.3, D1: 6.2 };
export const ICF_BAR_GP = 10;
export const icfBar = (pos, line) => ICF_BARS[`${pos === 'D' ? 'D' : 'F'}${line}`] ?? null;
/**
 * The chip's read: his season ICF whatever tab is picked (it predicts his next game's shots best; L15, L10 and L5 are each
 * worse), and `move` 'up' / 'down' when the picked window (`key`, `label` as the toggle prints it) sits 30%+ off it. No arrow
 * on a season tab or a window under five games. `over` when his season clears his line's 3+ shots bar (`slot` { pos, line }).
 * { value, move, over, text }; null when the slate carries no ICF for him.
 */
export function icfAt(icf, key, label, slot = null) {
  if (!icf?.windows) return null;
  const season = icf.windows[`season-${icf.year}`] || null;
  const w = icf.windows[key] || null;
  const picked = !!key && !String(key).startsWith('season-');
  const ratio = picked && season?.v > 0 && w && w.n >= ICF_MOVE.minGames ? w.v / season.v : null;
  const move = ratio == null ? null : ratio >= ICF_MOVE.up ? 'up' : ratio <= ICF_MOVE.down ? 'down' : null;
  const now = season ? `${season.v.toFixed(1)} ICF (shot attempts) a game this season, ${season.n} GP` : 'no game this season';
  const words = WORDS[key] || `the ${label} season`;
  const then = !key || key === `season-${icf.year}` ? '' : w ? `; ${w.v.toFixed(1)} over ${words}, ${w.n} GP` : `; no stored game in ${words}`;
  const bar = slot ? icfBar(slot.pos, slot.line) : null;
  const over = bar != null && season?.n >= ICF_BAR_GP && season.v >= bar;
  const why = over ? `; over the ${bar.toFixed(1)} where a ${slot.pos === 'D' ? 'pair' : 'line'} ${slot.line} skater gets 3+ shots half the time` : '';
  return { value: season ? season.v.toFixed(1) : '–', move, over, text: now + then + why };
}

/** The figure alone for a list (Best bets): { value, over, text } off his season, null before a game this season. */
export function seasonIcf(icf, slot) {
  const r = icf?.windows?.[`season-${icf.year}`] ? icfAt(icf, null, null, slot) : null;
  return r && { value: r.value, over: r.over, text: r.text };
}
