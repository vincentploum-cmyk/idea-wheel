import { describe, expect, test, afterEach } from '@jest/globals';
import { fetchSchedule } from '../lib/nhl-data/api';

// fetchSchedule's ten-minute memo answers the quick readers (a page load) only: a full read decides what to ingest
// from the game states.
describe('fetchSchedule', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  test('a full read always goes upstream; a quick one answers from the last read', async () => {
    const date = '2026-11-29';
    const states = ['LIVE', 'OFF', 'FINAL'];
    let calls = 0;
    global.fetch = async () => { const gameState = states[Math.min(calls++, states.length - 1)]; return { status: 200, ok: true, json: async () => ({ gameWeek: [{ date, games: [{ id: 1, gameType: 2, gameState, awayTeam: { abbrev: 'EDM' }, homeTeam: { abbrev: 'SEA' } }] }] }) }; };
    expect((await fetchSchedule(date))[0].state).toBe('LIVE');
    expect((await fetchSchedule(date))[0].state).toBe('OFF');
    expect(calls).toBe(2);
    expect((await fetchSchedule(date, { quick: true }))[0].state).toBe('OFF');
    expect(calls).toBe(2);
  });
});
