import { describe, expect, jest, test } from '@jest/globals';

// ESPN's scoreboard drops `odds` from a finished event: the stored week keeps the last line it read, since the
// projections and the graded picks of a final are rebuilt from the stored schedule.
const files = new Map();
const bucket = {
  async list() { return { data: [], error: null }; },
  async download(path) {
    if (!files.has(path)) return { data: null, error: new Error('not found') };
    const text = files.get(path);
    return { data: { text: async () => String(text), size: text.length }, error: null };
  },
  async upload(path, body) { files.set(path, await body.text()); return { data: { path }, error: null }; },
  async remove(paths) { for (const p of paths) files.delete(p); return { data: null, error: null }; },
};
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
jest.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
jest.mock('@supabase/ssr', () => ({ createServerClient: () => ({}) }));
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => bucket } }) }));
jest.mock('../lib/nfl/espn', () => ({ ...jest.requireActual('../lib/nfl/espn'), fetchWeek: jest.fn() }));

const { fetchWeek } = require('../lib/nfl/espn');
const { ensureSchedule, P } = require('../lib/nfl/store');
const { readJson } = require('../lib/nhl-store');

const wk = { season: 2026, week: 12, type: 2 };
const game = (id, more) => ({ id, date: '2026-11-22T18:00Z', away: 'LAR', home: 'SEA', state: 'pre', final: false, awayScore: null, homeScore: null, odds: null, ...more });
const week = (games) => ({ season: 2026, type: 2, week: 12, byes: [], games, calendar: [], fetchedAt: new Date().toISOString() });
const stored = async () => Object.fromEntries((await readJson(P.schedule(wk), { fresh: true })).games.map((g) => [g.id, g.odds]));

describe('the stored NFL week keeps the book’s line', () => {
  test('a final comes back without odds: the line read before the game stays; a newer line replaces the old', async () => {
    const line = { spread: 'LAR -6.5', total: 51.5 };
    fetchWeek.mockResolvedValueOnce(week([game('g1', { odds: line }), game('g2', { odds: { spread: 'SEA -3', total: 44.5 } }), game('g3')]));
    await ensureSchedule(wk, { force: true, results: false });
    expect(await stored()).toEqual({ g1: line, g2: { spread: 'SEA -3', total: 44.5 }, g3: null });
    fetchWeek.mockResolvedValueOnce(week([game('g1', { state: 'post', final: true, awayScore: 27, homeScore: 20 }), game('g2', { odds: { spread: 'SEA -2.5', total: 45.5 } }), game('g3')]));
    const { schedule } = await ensureSchedule(wk, { force: true, results: false });
    expect(await stored()).toEqual({ g1: line, g2: { spread: 'SEA -2.5', total: 45.5 }, g3: null });
    expect(schedule.games.find((g) => g.id === 'g1')).toMatchObject({ final: true, awayScore: 27, odds: line });
  });
});
