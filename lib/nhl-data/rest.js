// The teams that played the night before a slate: the second night of a back-to-back for them (the 1+ point cut,
// rest-points.js; the saves read's lift, goalies-pure.js SAVES_B2B). A run is often built the evening before its slate,
// while last night's late games are still on (the stored games file holds finals only: on 2026-12-19 at 05:41 UTC it had
// 8 of the night's 9, San Jose at Vancouver still playing), so the night's schedule counts too: the stored lineups
// file's games (captured for every slate), else the NHL schedule. Server only.
import { readJson } from '../nhl-store';
import { fetchSchedule } from './api';
import { dayBefore } from './goalies-pure';
import { teamAbbrFromText } from './teams';

// Spelled here, as in goalies.js: ingest.js imports the autorun, which imports this.
const gamesPath = (date) => `data/games/${date}.json`;
const lineupsPath = (date) => `data/lineups/${date}.json`;
const abbrOf = (t) => teamAbbrFromText(t?.abbrev ?? t) || (typeof t === 'string' ? t.toUpperCase() : null);

/** The abbreviations of the teams in a list of games ({ away, home } as abbreviations or { abbrev }), regular season and playoffs. */
export function teamsOfGames(games) {
  const out = new Set();
  for (const g of games || []) {
    if (!g || (g.gameType != null && ![2, 3].includes(Number(g.gameType)))) continue;
    for (const t of [g.away, g.home]) { const a = abbrOf(t); if (a) out.add(a); }
  }
  return out;
}

/**
 * The teams that played on the day before `date` (YYYY-MM-DD): the stored finals and the stored schedule of that night,
 * the NHL's schedule when neither is stored. { date, teams: [abbr], source } — never throws; an empty list on no games.
 */
export async function teamsPlayedNightBefore(date) {
  const night = dayBefore(date);
  const [finals, lineups] = await Promise.all([
    readJson(gamesPath(night)).catch(() => null),
    readJson(lineupsPath(night)).catch(() => null),
  ]);
  const teams = teamsOfGames(finals?.games);
  for (const t of teamsOfGames(lineups?.games)) teams.add(t);
  let source = [finals?.games?.length ? 'finals' : null, lineups?.games?.length ? 'lineups' : null].filter(Boolean).join('+');
  if (!teams.size) {
    const schedule = await fetchSchedule(night, { quick: true }).catch(() => []);
    for (const t of teamsOfGames(schedule)) teams.add(t);
    source = 'schedule';
  }
  return { date: night, teams: [...teams].sort(), source };
}
