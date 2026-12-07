import { describe, expect, test, jest } from '@jest/globals';

// GET /api/nhl/data/store: the read-only window on the store. It lists and reads, never serves data/config/ (the sync
// token's hash), and refuses a path that climbs out of its folder. And `authorize` takes the sync token on any GET but
// on a write only where the route allows it.
const mockFiles = new Map([
  ['data/propfinder/opponents-rw-l10-2026.json', { teams: [{ team: 'OTT', sog: 7.9 }] }],
  ['data/config/sync-token.json', { hash: 'x' }],
]);
const mockOk = { value: true };
jest.mock('@/lib/nhl-store', () => ({
  checkKey: (p) => { if (!p || /(^|\/)\.\.?(\/|$)|[\\?#]/.test(p)) throw new Error('bad store key'); return p; },
  readJson: async (p) => mockFiles.get(p) ?? null,
  readBlob: async () => null,
  listNames: async (prefix) => [...mockFiles.keys()].filter((k) => k.startsWith(`${prefix}/`)).map((k) => k.slice(prefix.length + 1).split('/')[0]),
  getSessionUser: async () => null,
  isNhlAdmin: () => false,
}));
jest.mock('@/lib/nhl-data/util', () => {
  const real = jest.requireActual('@/lib/nhl-data/util');
  return { ...real, authorize: async (...a) => (mockOk.value ? { ok: true, via: 'token' } : real.authorize(...a)) };
});

const { GET } = require('@/app/api/nhl/data/store/route');
const get = (q) => GET(new Request(`https://ideareels.io/api/nhl/data/store?${q}`));

describe('the store read route', () => {
  test('reads a stored JSON file and lists a folder', async () => {
    const file = await get('path=data/propfinder/opponents-rw-l10-2026.json');
    expect(file.status).toBe(200);
    expect((await file.json()).teams[0].team).toBe('OTT');
    const list = await get('list=data/propfinder/');
    expect((await list.json()).names).toEqual(['opponents-rw-l10-2026.json']);
    expect((await get('path=data/propfinder/none.json')).status).toBe(404);
  });

  test('never serves data/config, nor a path that climbs', async () => {
    expect((await get('path=data/config/sync-token.json')).status).toBe(403);
    expect((await get('list=data/config')).status).toBe(403);
    expect((await (await get('list=data')).json()).names).toEqual(['propfinder']);
    expect((await get('path=data/propfinder/../config/sync-token.json')).status).toBe(400);
    expect((await get('')).status).toBe(400);
  });

  test('signed out with no token it answers 401; a write without allowToken ignores the token', async () => {
    mockOk.value = false;
    expect((await get('list=data')).status).toBe(401);
    const { authorize } = jest.requireActual('@/lib/nhl-data/util');
    process.env.NHL_ACTIONS_TOKEN = 'a-test-token-of-enough-length';
    const req = (method) => new Request('https://ideareels.io/api/nhl/data/picks', { method, headers: { authorization: 'Bearer a-test-token-of-enough-length' } });
    expect((await authorize(req('GET'))).ok).toBe(true);
    expect((await authorize(req('POST'))).ok).toBe(false);
    expect((await authorize(req('POST'), { allowToken: true })).ok).toBe(true);
    expect((await authorize(new Request('https://ideareels.io/api/nhl/data/picks'))).ok).toBe(false);
    delete process.env.NHL_ACTIONS_TOKEN;
    mockOk.value = true;
  });
});
