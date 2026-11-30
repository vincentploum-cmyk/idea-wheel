import { describe, expect, test, jest } from '@jest/globals';
import { indexModelRows, modelKey, latestModelRun } from '../lib/nhl-data/model-runs';

// The run store: manifests by id, listed newest first as nhl-store's listRuns does (the newest `limit` ids).
const mockManifests = new Map();
jest.mock('../lib/nhl-store', () => {
  const ids = () => [...mockManifests.keys()].sort().reverse();
  return {
    listRuns: async (limit = 60) => ids().slice(0, limit).map((id) => mockManifests.get(id)),
    listNames: async (prefix) => (prefix === 'runs' ? [...mockManifests.keys()] : []),
    isValidRunId: (id) => /^\d{8}-\d{6}-[a-z0-9]{6}$/.test(id),
    getRun: async (id) => mockManifests.get(id) ?? null,
    getRunResults: async () => [],
    runsRevision: () => 0,
  };
});
import { isOnFire } from '../components/nhl/model-core';

describe('model run index', () => {
  test('rows are keyed by team abbreviation and normalised name', () => {
    const idx = indexModelRows([
      { name: 'Evan Bouchard', team: 'Oilers', pos: 'D', lambdaS: 2.9, lambdaG: 0.21, goalOpportunityLambda: 0.26, p3s: 0.41, p4s: 0.2, p1g: 0.18, gateOpen: true, todayLine: 1, signalScore: 61 },
      { name: 'Alexis Lafrenière', team: 'NYR', pos: 'LW', lambdaS: 2.4, lambdaG: 0.3 },
      { team: 'NYR' },
    ]);
    expect(idx[modelKey('EDM', 'Evan Bouchard')]).toMatchObject({ sog: 2.9, g: 0.21, gOpp: 0.26, p3s: 0.41, line: 1, pos: 'D' });
    expect(idx[modelKey('Rangers', 'Alexis Lafreniere')]).toMatchObject({ sog: 2.4, gOpp: null });
    expect(idx[modelKey('EDM', 'Evan Bouchard')].fire).toBe(false);
    expect(Object.keys(idx)).toHaveLength(2);
  });
  test('the boards’ inputs ride on the compact row: 5+ SOG, 2+ G and the attack score', () => {
    const idx = indexModelRows([{ name: 'Tage Thompson', team: 'BUF', p5s: 0.21, p2g: 0.09, attackScore: 77 }]);
    expect(idx[modelKey('BUF', 'Tage Thompson')]).toMatchObject({ p5s: 0.21, p2g: 0.09, attack: 77 });
    expect(indexModelRows([{ name: 'X', team: 'BUF' }])[modelKey('BUF', 'X')]).toMatchObject({ p5s: null, p2g: null, attack: null });
  });
  test('the model’s flame rides on the row: 1+ point ≥ 50%, 2.0+ iSCF/G, 16+ minutes', () => {
    const hot = { name: 'Nathan MacKinnon', team: 'COL', p1p: 0.62, playerIscf: 3.6, effectiveToi: 21.5 };
    expect(isOnFire(hot)).toBe(true);
    expect(isOnFire({ ...hot, p1p: 0.49 })).toBe(false);
    expect(isOnFire({ ...hot, playerIscf: 1.9 })).toBe(false);
    expect(isOnFire({ ...hot, effectiveToi: undefined, playerToi: 15.9 })).toBe(false);
    expect(isOnFire({ ...hot, effectiveToi: undefined, playerToi: 16 })).toBe(true);
    expect(isOnFire(null)).toBe(false);
    expect(indexModelRows([hot])[modelKey('COL', 'Nathan MacKinnon')]).toMatchObject({ fire: true, p1p: 0.62 });
  });
});

describe('the newest run for a date', () => {
  test('a date older than the newest 80 runs still finds its own run', async () => {
    // 12 runs a day for 15 days (180 runs), each saved the slate's UTC day.
    for (let d = 16; d <= 30; d++) {
      for (let h = 12; h < 24; h++) {
        const id = `202611${d}-${h}0000-aaaaaa`;
        mockManifests.set(id, { id, slateDate: `2026-11-${d}`, createdAt: `2026-11-${d}T${h}:00:00Z`, hasResults: true });
      }
    }
    expect((await latestModelRun('2026-11-20'))?.id).toBe('20261120-230000-aaaaaa');
    expect((await latestModelRun('2026-11-30'))?.id).toBe('20261130-230000-aaaaaa');
    expect(await latestModelRun('2026-11-01')).toBeNull();   // no run saved for it
  });
});
