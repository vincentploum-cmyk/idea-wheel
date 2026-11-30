import { describe, expect, test, jest } from '@jest/globals';

jest.mock('@/lib/nhl-data/util', () => ({ ...jest.requireActual('@/lib/nhl-data/util'), authorize: async () => ({ ok: true }) }));
jest.mock('@/lib/nhl-store', () => ({ readJson: async () => null }));
jest.mock('@/lib/nhl-data/ingest', () => ({ gamesPath: (d) => `data/games/${d}.json` }));
jest.mock('@/lib/nhl-data/positions', () => ({ positionsPath: (d) => `data/positions/${d}.json` }));

const { GET } = require('@/app/api/nhl/data/lineups/audit/route');
const call = (q) => GET(new Request(`https://ideareels.io/api/nhl/data/lineups/audit?${q}`));

describe('the lineup audit route', () => {
  test('a date that is no date is a 400, with or without `from`', async () => {
    for (const q of ['to=2026-11-3', 'to=2026-13-01', 'to=nope', 'from=2026-13-01&to=2026-11-30', 'from=2026-11-30&to=2026-11-01']) expect((await call(q)).status).toBe(400);
  });
  test('a real range answers', async () => {
    const res = await call('from=2026-11-01&to=2026-11-03');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ from: '2026-11-01', to: '2026-11-03', totals: { dates: 0 } });
    expect((await call('to=2026-11-03')).status).toBe(200);
  });
});
