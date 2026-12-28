import { beforeEach, expect, jest, test } from '@jest/globals';

// A run saved from the browser carries the first power-play unit as known then, like the server's own runs.
let mockPage; const mockSaved = [];
jest.mock('@/lib/nhl-store', () => ({
  ...jest.requireActual('@/lib/nhl-store'),
  requireNhlAdmin: async () => ({ user: { email: 'a@b.c' } }),
  readJson: async (p) => { if (mockPage instanceof Error) throw mockPage; return p === 'data/rotowire/2999-01-01.json' ? mockPage : null; },
  createRun: async (r) => { mockSaved.push(r); return { id: 'x' }; },
}));
const { POST } = require('../app/api/nhl/runs/route');

const file = { arrayBuffer: async () => new ArrayBuffer(1) };
const rows = [{ name: 'Zach Werenski', team: 'Blue Jackets' }, { name: 'Matt Boldy', team: 'MIN' }, { name: 'Depth Man', team: 'MIN' }, { name: 'No Page', team: 'BOS' }];
const save = async (slateDate, results = rows) => {
  const f = { season: file, l5: file, summary: JSON.stringify({ slateDate }), results: JSON.stringify(results) };
  const res = await POST({ formData: async () => ({ get: (k) => f[k] ?? null }) });
  expect(res.status).toBe(201);
  return mockSaved.pop().results;
};
beforeEach(() => { mockPage = { teams: { CBJ: { pp1: [{ name: 'Zach Werenski' }] }, MIN: { pp1: [{ name: 'Matthew Boldy' }] } } }; });

test('the unit is on every row, null for a team without one', async () => {
  expect((await save('2999-01-01')).map((r) => r.pregamePP1)).toEqual([true, true, false, null]);
});
test('with both units posted the row says which one', async () => {
  mockPage.teams.MIN.pp2 = [{ name: 'Second Unit' }];
  expect((await save('2999-01-01')).map((r) => r.pregamePPUnit)).toEqual([null, 1, 0, null]);
});
test('a past slate is left unstamped, and a failed read still saves the run', async () => {
  expect((await save('2026-01-01'))[0].pregamePP1).toBeUndefined();
  mockPage = new Error('store down');
  expect(await save('2999-01-01')).toEqual(rows);
});
