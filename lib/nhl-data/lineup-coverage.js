import { lineupRowsFromSnapshot } from './positions';

/**
 * How much of a slate the lineups workbook covers, for the status route's `lineups` slot: { games, of, complete,
 * fetchedAt } or null. It reads what `buildLineups` (build.js) serves: the position snapshot's lines when it has any
 * (beat writers, NHL.com, Daily Faceoff, the depth chart, the last lineup), else NHL.com's preview rows. A game counts
 * when both its teams have rows; `complete` holds the browser's run back until every game does, because the model's
 * lineup filter drops the skaters of a team the workbook leaves out. Until 2026-11-30 the slot counted the preview
 * rows alone, so while NHL.com had not posted every preview the browser ran and saved the model with no lineups at
 * all, over the server's lineup-aware automatic run.
 */
export function lineupCoverage(snapshot, previewFile) {
  const snapGames = Object.values(snapshot?.games || {});
  const covered = snapGames.filter((g) => [g.away, g.home].every((abbr) => lineupRowsFromSnapshot(abbr, g.teams?.[abbr]).length > 0)).length;
  const anyRows = covered > 0 || snapGames.some((g) => [g.away, g.home].some((abbr) => lineupRowsFromSnapshot(abbr, g.teams?.[abbr]).length > 0));
  const preview = previewFile?.games || [];
  if (anyRows) {
    const of = Math.max(snapGames.length, preview.length);
    return { games: covered, of, complete: covered === of, fetchedAt: snapshot.updatedAt || null };
  }
  const games = preview.filter((g) => g.rows?.length).length;
  return games ? { games, of: preview.length, complete: games === preview.length, fetchedAt: previewFile.fetchedAt } : null;
}
