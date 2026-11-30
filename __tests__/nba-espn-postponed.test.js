import { describe, expect, test } from '@jest/globals';
import { parseScoreboard } from '../lib/nba/espn';

// ESPN keeps a postponed game on its original date for good (CHA @ LAL, 2025-01-09: status.type as below).
const event = (id, away, home, type) => ({ id, date: '2025-01-10T03:30Z', status: { type }, competitions: [{ competitors: [{ homeAway: 'away', score: '0', team: { abbreviation: away } }, { homeAway: 'home', score: '0', team: { abbreviation: home } }] }] });

describe('the scoreboard', () => {
  test('a postponed or cancelled game is not one of the night\'s games', () => {
    const { games } = parseScoreboard({ events: [
      event('1', 'CHA', 'LAL', { id: '6', name: 'STATUS_POSTPONED', state: 'post', completed: false, shortDetail: 'Postponed' }),
      event('2', 'BOS', 'DET', { name: 'STATUS_CANCELED', state: 'post', completed: false, shortDetail: 'Canceled' }),
      event('3', 'MIA', 'ORL', { name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: 'Final' }),
      event('4', 'DEN', 'UTAH', { name: 'STATUS_SCHEDULED', state: 'pre', completed: false, shortDetail: '10:00 PM' }),
    ] });
    expect(games.map((g) => g.id).sort()).toEqual(['3', '4']);
  });
});
