// Display helpers of the Model tab (NhlModel.jsx), kept apart so they can be tested without the model's bundle.
// Nothing here touches a figure the model computes.

/**
 * The colours of the All Players role chip: green when the model moved him up a line, red when it moved him down
 * (`lineBoost`, model-core's lineMoveMultiplier), grey otherwise. Red used to compare the posted line with
 * `impliedLine`, the TOI ladder on the forwards' minute cuts, which painted every defenseman on his usual pair as
 * demoted although the model saw no move.
 */
export function lineChipTone(r) {
  const boost = Number(r?.lineBoost) || 0;
  if (boost > 0) return { background: '#dcfce7', color: '#15803d' };
  if (boost < 0) return { background: '#fee2e2', color: '#dc2626' };
  return { background: 'rgba(0,0,0,0.05)', color: '#4b4a5c' };
}

/** The Eastern calendar day (YYYY-MM-DD) for an export's file name: slates are dated in ET, and from 7 PM EST the UTC day is tomorrow. */
export function exportStamp(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * The rows the Top boards rank once the board's read is printed over the run (withBoardRows, lib/nhl-data/board-reads.js):
 * a skater the board has no read for (`board: null`) keeps the run's uncalibrated chances, which sit above the
 * calibrated ones and put him at the head of a list he is not on anywhere else on the site. He stays in All Players.
 * With no overlay (`board` undefined on every row) every row is kept.
 */
export function boardRanked(rows) {
  return Array.isArray(rows) ? rows.filter((r) => r?.board !== null) : rows;
}

/**
 * Every row with a `rowId` unique on the slate: `name-venue-game`, and `#2` … for a second skater of the same name
 * on the same team (Vancouver's two Elias Petterssons), who shared one React key and one expanded-row identity.
 */
export function withRowIds(rows) {
  const seen = new Map();
  return (rows || []).map((r) => {
    const base = `${r.name}-${r.venue}-${r.game}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...r, rowId: n > 1 ? `${base}#${n}` : base };
  });
}

/** The hover on a printed chance: the run's own figure when the board's read is printed over it (`row.run`). */
export function statedTitle(r, field) {
  if (!r?.run || r.run[field] == null) return undefined;
  const shown = Math.round((r[field] || 0) * 100); const stated = Math.round(r.run[field] * 100);
  return shown === stated ? 'As Best bets prints it; the run said the same.' : `The run as stated: ${stated}%. Shown as Best bets prints it.`;
}

/** The field a Top 5 card's headline prints, so its hover compares the run's figure with that one. */
export const headlineField = (market) => (market === 'shots' ? 'p4s' : market === 'goals2' ? 'p2g' : 'p1g');

/** The merged "All Ideas" list of Bet Ideas, best first, at most `max`: the tab's count is this list's length. */
export function allIdeasOf(singles, sgps, parlays, max = 40) {
  return [...singles, ...sgps, ...parlays].sort((a, b) => b.combinedProb - a.combinedProb).slice(0, max);
}

/** A goalie's save lines, best first (the edge over the line plus the chance), as { line, needed, prob, edge }. */
export function sortSaveLines(lines) {
  return [...lines].sort((a, b) => (b.edge + b.prob * 8) - (a.edge + a.prob * 8));
}

/** "+3.7" / "-1.2" / "0": the edge of a save line with its sign. */
export const signedEdge = (edge) => `${edge > 0 ? '+' : ''}${edge}`;
