// The NFL board: the shared builder (lib/picks/board.js) bound to the NFL's markets; a season
// read is capped at 17 games. The yardage and reception markets carry ladders (the book's
// alternate lines, else rungs by the market's step) and so each side's players their ranges.
import { makeBoard } from '../picks/board';
import { makeShuffle } from '../picks/shuffle';
import { markets, SHUFFLE_MARKETS } from './markets';
import { teamName } from './teams';
import { characteristics } from './characteristics';
import { profile } from './profile';
import { nflProjections } from './projections';
import { sheetDefense } from './snapshot';
import { applyRosterStatus } from './roster-status';
import { leanRows } from './tendencies';

export const LADDER_MARKETS = ['pass_yds', 'rush_yds', 'rec_yds', 'receptions', 'rush_rec_yds', 'pass_td', 'targets', 'rush_att', 'pass_cmp',
  // Since 2026-11-01 (PropFinder's lines on them read): the defense, the kicker and the first half's yards.
  'def_tkl', 'def_tkl_ast', 'kick_pts', 'h1_pass_yds', 'h1_rush_yds', 'h1_rec_yds'];
// Receptions off his targets × his catch rate (board.js volumeOf); the made count stands in without targets in the logs.
export const VOLUME_MARKETS = { rec: { att: 'tgt' } };
/**
 * The NFL's cocktail (lib/picks/board.js COCKTAIL_DEFAULTS otherwise): the defense table counted at gp / (gp + 8) of
 * itself (`matchupK`), so a table of three games reads a quarter of the way — measured on 2025's weeks 4–18 (the pooled
 * yards miss −0.9%) and checked on 2026's weeks 1–7 (−2.6%; docs/audits/2026-11-01-nfl-backtest.md).
 */
export const COCKTAIL = { matchupK: 8, vacatedShare: 0, withoutSplit: false };
/**
 * No injury hand-over on the NFL (2026-11-03, docs/audits/2026-11-03-nfl-volume.md, tools/audit/nfl_volume.py): a teammate
 * out tonight moves no player's read. Measured case by case on 2026's weeks 1–7 (fitted on nothing), his own last five
 * read his targets and carries tonight closer than any hand-over: the vacated lift at the board's 0.6 put the targets
 * within one of what he got 29.0% of the games with a same-group teammate missing (35.7% without the lift), the carries
 * within two 16.9% (33.8%), and the without split at n / (n + 4) cost 5.5 points of the targets' close calls (95%
 * interval −11.0 to −0.8). `vacatedShare: 0` (no lift), `withoutSplit: false` (no split).
 */
/** The board with any cocktail, for the audit's A / B (tools/audit/nfl-audit.mjs). */
export const nflBoard = (cocktail = COCKTAIL) => makeBoard({ markets, teamName, seasonCap: 17, h2hGames: 4, ladderMarkets: LADDER_MARKETS, characteristics, profile, volumeMarkets: VOLUME_MARKETS, cocktail });
const board = nflBoard();
export const { statOf, clears, logRates, logAverages, ownWindows, ladderOf, envPosFor, chanceOf, formOf, softSpot, mergeCandidates, actualFor, buildNotes, WEIGHTS, SHRINK_K, TABLE_SIZE, TABLE_MIN, FORM } = board;
/** The board with the week's projections on it (lib/nfl/projections.js: projected yards and touchdown chances, no price). */
// The detailed cheat sheet's defense snapshots (lib/nfl/snapshot.js) go in first: their tiles placed on the positions and
// slots of the offense they face (`meta.oppRanks`, blended with PropFinder's cells in every yards projection), the
// defenses' weak and strong spots on the board as `sheetDefense`.
/** The build on any board (`nflBoard(cocktail)`) with any projection constants (`params`, lib/nfl/projections.js PARAMS). */
// PropFinder's roster status goes in first (lib/nfl/roster-status.js): a player on IR or off the roster is no play. His past
// targets stay in his side's (`sidePlayers`, the pull before the filter: a receiver's target share for the big games).
export const makeBuild = (b0 = board, { params = null } = {}) => (args0) => {
  const args = args0.pf ? { ...args0, pf: applyRosterStatus(args0.pf) } : args0;
  const { sheets, defense } = sheetDefense(args.sheets || [], args.pf?.data?.defense || null);
  const b = b0.buildBoard({ ...args, sheets });
  b.sheetDefense = defense;
  b.projections = nflProjections(b, { pf: args.pf || null, sidePlayers: args0.pf?.data?.players || null, results: args.results || {}, season: args.season, sheetDefense: defense, params, helpers: { logAverages: b0.logAverages, actualFor: b0.actualFor, statOf: b0.statOf } });
  // Team Tendencies' lean on the yards / volume lines, both sides at the best book (lib/nfl/tendencies.js).
  b.leans = leanRows({ players: args.pf?.data?.players || [], games: b.games || [], teams: args.pf?.matchups?.tend || null });
  return b;
};
export const buildBoard = makeBuild(board);
/** The projections again on a built board with other constants (the audit's grid: the board is built once a week). */
export const reproject = (b, args, params, b0 = board) => nflProjections(b, { pf: args.pf || null, results: args.results || {}, season: args.season, sheetDefense: b.sheetDefense || null, params, helpers: { logAverages: b0.logAverages, actualFor: b0.actualFor, statOf: b0.statOf } });

export { SHUFFLE_MARKETS };
export const { shuffleOf, heightsOf } = makeShuffle({ board, markets: SHUFFLE_MARKETS });
