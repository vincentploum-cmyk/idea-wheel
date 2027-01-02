// The player card's "Back-to-back" box (Vincent, 2027-01-01: "Add the b2b check box on the player's card to show how the player
// performed on b2bs"): his games this season on the second night of a back-to-back, the night after another game of his team's.
// The team's nights are read off the stored rows, so a night he sat out himself still counts as one his team played.
import { addDays } from './util';
import { playerProfile, seasonOfDate } from './profile';

// The league's nights are the same for every card, so they are kept with the stored rows they were read from.
const kept = new WeakMap();
function nightsOf(rows) {
  if (!kept.has(rows)) kept.set(rows, new Set(rows.map((r) => `${r.team}|${r.date}`)));
  return kept.get(rows);
}

/** Whether `team` played the night before `date`: the card shows the box on those nights alone (Vincent, 2027-01-02). */
export const playedNightBefore = (rows, team, date) => !!team && nightsOf(rows).has(`${team}|${addDays(date, -1)}`);

/** Of `games` (a player's rows), this season's before `date` that his team played the day after another game. */
export function backToBackGames(rows, games, date) {
  const nights = nightsOf(rows);
  const season = seasonOfDate(date);
  return games.filter((r) => r.date < date && seasonOfDate(r.date) === season && nights.has(`${r.team}|${addDays(r.date, -1)}`));
}

/**
 * The card's own profile over those games alone: { stats, hits, periodHits, games, h2hGames }, `games` empty when there is none, and
 * `rest`, his averages over this season's other games before the date, to read them against.
 */
export function backToBack(rows, mine, { opp = null, venue = null, date }) {
  const second = backToBackGames(rows, mine, date);
  const { stats, hits, periodHits, games, h2hGames } = playerProfile(second, { opp, venue, history: 82 });
  const ids = new Set(second.map((g) => g.gameId));
  const others = mine.filter((r) => r.date < date && seasonOfDate(r.date) === seasonOfDate(date) && !ids.has(r.gameId));
  return { stats, hits, periodHits, games, h2hGames, rest: playerProfile(others).stats.season };
}
