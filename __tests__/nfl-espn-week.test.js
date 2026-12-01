import { describe, expect, jest, test } from '@jest/globals';
import { fetchWeek } from '../lib/nfl/espn';
import { getJson } from '../lib/picks/http';

jest.mock('../lib/picks/http', () => ({ getJson: jest.fn() }));

const board = (year) => ({ season: { year, type: 2 }, week: { number: 1 }, events: [{ id: '1', date: `${year}-09-10T00:20Z`, status: { type: { state: 'post', completed: true } }, competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: 'SEA' }, score: '20' }, { homeAway: 'away', team: { abbreviation: 'NE' }, score: '17' }] }] }] });

// ESPN's scoreboard reads the season from `dates=`; `year=` is ignored and answered with ESPN's current season.
describe('fetchWeek asks for its season', () => {
  test('the season goes as dates=, and the games come back', async () => {
    getJson.mockResolvedValueOnce(board(2027));
    const got = await fetchWeek(2027, 1, 2);
    const url = getJson.mock.calls.at(-1)[0];
    expect(url).toContain('dates=2027');
    expect(url).not.toContain('year=');
    expect(got.games).toHaveLength(1);
  });
  test('another season’s answer is not handed back to be stored', async () => {
    getJson.mockResolvedValueOnce(board(2026));
    expect(await fetchWeek(2027, 1, 2)).toBeNull();
  });
  test('an answer without a season (none scheduled yet) is an empty week', async () => {
    getJson.mockResolvedValueOnce({ events: [] });
    expect((await fetchWeek(2027, 1, 2)).games).toEqual([]);
  });
});
