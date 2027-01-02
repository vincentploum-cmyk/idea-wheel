// The player card's "Similar defense" box (Vincent, 2026-12-28: "so that I know how players performed against similar defenses
// this season"): his games this season against opponents that ranked among the nine nearest to tonight's in what they allowed his
// position, the same games as "Similar" in Who to pick tonight (similarGames, tonight-picks-pure.js). Two sets: shots allowed
// for the Shots tab, scoring chances allowed for Goals, Points and Assists; blocks and hits have none.
import { allowedRanks, similarBand, similarGames, TONIGHT_STATS } from './tonight-picks-pure';
import { playerProfile, seasonOfDate } from './profile';
import { backToBack } from './back-to-back';

// The league's ranks are the same for every card, so they are kept with the stored rows they were read from.
const kept = new WeakMap();
function ranksOf(rows, season) {
  const bySeason = kept.get(rows) || new Map();
  if (!bySeason.has(season)) { bySeason.set(season, allowedRanks(rows.filter((r) => seasonOfDate(r.date) === season))); kept.set(rows, bySeason); }
  return bySeason.get(season);
}

/**
 * { shots, goals }, each { rank, teams, value, window, band, pos, opp, stats, hits, periodHits, games, h2hGames } — the card's
 * own profile over those games alone — or null without a read on tonight's opponent. Null without an opponent or a position.
 */
export function similarDefense(rows, mine, { opp, pos, venue = null, date }) {
  if (!opp || !pos || !date) return null;
  const season = seasonOfDate(date);
  const ranks = ranksOf(rows, season);
  const his = mine.filter((r) => seasonOfDate(r.date) === season);
  const read = (kind) => {
    const { matchup, games } = similarGames(his, ranks, { opp, pos, date, key: TONIGHT_STATS[kind].allowed });
    if (!matchup) return null;
    const { stats, hits, periodHits, games: list, h2hGames } = playerProfile(games, { opp, venue, history: 82 });
    const oppRank = new Map(games.map((g) => [g.gameId, g.oppRank]));
    const ranked = (gs) => gs.map((g) => ({ ...g, oppRank: oppRank.get(g.gameId) ?? null }));
    return { rank: matchup.rank, teams: matchup.teams, value: matchup.value, window: matchup.games, band: similarBand(matchup.rank, matchup.teams), pos, opp, stats, hits, periodHits, games: ranked(list), h2hGames: ranked(h2hGames),
      b2b: backToBack(rows, games, { opp, venue, date }) };   // the ones that were also his team's second night running, for both boxes ticked
  };
  return { shots: read('shots'), goals: read('goals') };
}
