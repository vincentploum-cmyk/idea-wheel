import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import fixture from './fixtures/propfinder-nhl-odds.json';

// The tracker's store side: one light pull, the log and the pages' prices written once each, the pattern read once, a failure kept and rested on.
const mockFiles = new Map(); const mockWrites = [];
let mockRead = null;
jest.mock('@/lib/nhl-store', () => ({
  readJson: async (p) => { if (mockRead) throw new Error(mockRead); return mockFiles.has(p) ? JSON.parse(mockFiles.get(p)) : null; },
  writeJson: async (p, v) => { await new Promise((r) => setTimeout(r, 2)); mockWrites.push(p); mockFiles.set(p, JSON.stringify(v)); },
  listNames: async () => [...mockFiles.keys()].filter((p) => p.startsWith('clv/nhl/')).map((p) => p.split('/').pop()),
}));
const mockGet = jest.fn(); const mockFull = jest.fn();
jest.mock('@/lib/nhl-data/propfinder-api', () => ({ pfGetJson: (...a) => mockGet(...a), bookOddsPath: (b) => `/NHL/odds?${b.join('&')}`, propfinderConfigured: () => true, pullPropfinder: (...a) => mockFull(...a) }));
const mockSchedule = jest.fn();
jest.mock('@/lib/nhl-data/api', () => ({ fetchSchedule: (...a) => mockSchedule(...a) }));
const mockPlayers = { 1: { id: 1, name: 'Bryan Rust', team: 'PIT', pos: 'RW' }, 2: { id: 2, name: 'Sidney Crosby', team: 'PIT', pos: 'C' }, 3: { id: 3, name: 'Sergei Murashov', team: 'PIT', pos: 'G' }, 4: { id: 4, name: 'Tage Thompson', team: 'BUF', pos: 'C' } };
jest.mock('@/lib/nhl-data/rosters', () => ({ loadPlayers: async () => ({ players: mockPlayers }) }));
jest.mock('@/lib/nhl-data/skater-props', () => ({ ...jest.requireActual('@/lib/nhl-data/skater-props'), skaterPropsPath: (d) => `skaters/${d}` }));
jest.mock('@/lib/nhl-data/goalie-props', () => ({ ...jest.requireActual('@/lib/nhl-data/goalie-props'), goaliePropsPath: (d) => `goalies/${d}` }));
jest.mock('@/lib/nhl-data/positions', () => ({ positionsPath: (d) => `positions/${d}` }));
jest.mock('@/lib/nhl-data/rotowire', () => ({ rotowirePath: (d) => `rotowire/${d}` }));
jest.mock('@/lib/nhl-data/ingest', () => ({ gamesPath: (d) => `games/${d}` }));
const mockPatterns = jest.fn(); const mockShuffle = jest.fn();
jest.mock('@/lib/nhl-data/patterns', () => ({ buildPatterns: (...a) => mockPatterns(...a) }));
jest.mock('@/lib/nhl-data/picks', () => ({ buildShuffle: (...a) => mockShuffle(...a) }));
const mockAuth = jest.fn();
jest.mock('@/lib/nhl-data/util', () => ({ ...jest.requireActual('@/lib/nhl-data/util'), authorize: (...a) => mockAuth(...a) }));

const { pullGaps, loadGapLog, priceGapPage, statusReader } = require('@/lib/nhl-data/price-gap');
const { GET } = require('@/app/api/nhl/data/price-gap/route');

const DATE = '2026-12-26'; const PATH = `clv/nhl/${DATE}.json`; const LIVE = `data/propfinder/live-prices/${DATE}.json`; const START = Date.parse('2026-12-27T00:00:00Z');
const at = (min) => START - min * 60000;
const pull = (min) => pullGaps(DATE, { now: () => at(min) });
// Another BUF skater, off a real item, so the game is tied by both teams.
const items = [...fixture.items, ...fixture.items.filter((x) => x.selection === 'Bryan Rust').map((x) => JSON.parse(JSON.stringify(x).replaceAll('Bryan Rust', 'Tage Thompson').replaceAll('46d3e792-5729-4b1e-8924-561ab71ac256', 'tt')))];

beforeEach(() => {
  mockFiles.clear(); mockWrites.length = 0; mockRead = null; delete globalThis.__nhlGapLog?.log; if (globalThis.__nhlGapLog) globalThis.__nhlGapLog.date = null;
  for (const m of [mockGet, mockFull, mockSchedule, mockPatterns, mockShuffle, mockAuth]) m.mockReset();
  let calls = 0; mockGet.mockImplementation(async () => (calls++ % 6 === 0 ? items : []));
  mockSchedule.mockResolvedValue([{ id: 1, away: 'BUF', home: 'PIT', startTimeUTC: new Date(START).toISOString(), state: 'FUT' }]);
  mockPatterns.mockResolvedValue({ rules: { builtThrough: '2026-12-20' }, games: [{ sides: [{ skaters: [{ id: 1, pills: { s3: { p: 0.4, selected: true, rule: 'a' }, g1: { p: 0.3 } } }] }] }] });
  mockShuffle.mockResolvedValue({ games: [{ skaters: [{ id: 1, chances: { p2: 0.7, p3: 0.44, p4: 0.2, p1g: 0.28 }, lamS: 2.4, lamG: 0.33 }] }] });
  mockAuth.mockResolvedValue({ ok: true });
});

describe('the pull', () => {
  test('the odds route alone, one write of the log and one of the pages’ prices, the prices kept slim, no raw payload', async () => {
    const r = await pull(300);
    expect(r).toMatchObject({ ok: true, pulled: true, unmatched: 0, opened: 7 });
    expect(mockGet).toHaveBeenCalledTimes(6);   // 17 books, three a call
    expect(mockGet.mock.calls.every(([p]) => p.startsWith('/NHL/odds?'))).toBe(true);
    expect(mockFull).not.toHaveBeenCalled();
    expect(mockWrites).toEqual([PATH, LIVE]);
    expect(mockFiles.get(PATH)).not.toMatch(/deepLink|sportsbook"|http/i);
    const live = JSON.parse(mockFiles.get(LIVE)).games[1];
    expect(live).toMatchObject({ at: new Date(at(300)).toISOString(), teams: ['BUF', 'PIT'] });
    expect(live.skaters.find((s) => s.name === 'Bryan Rust')).toMatchObject({ team: 'PIT', sog: { book: 'FanDuel' } });
    expect(mockFiles.get(LIVE)).not.toMatch(/deepLink|http|Kalshi|Pinnacle/i);
  });
  test('no game, or a look inside the hour: nothing asked, nothing written', async () => {
    mockSchedule.mockResolvedValueOnce([]);
    expect(await pull(300)).toMatchObject({ ok: true, pulled: false });
    await pull(300); mockGet.mockClear(); mockWrites.length = 0;
    expect(await pull(270)).toMatchObject({ ok: true, pulled: false });
    expect([mockGet.mock.calls.length, mockWrites.length]).toEqual([0, 0]);
  });
  test('two callers at once: one pull', async () => {
    const rs = await Promise.all([pull(300), pull(300)]);
    expect(rs.map((r) => r.pulled)).toEqual([true, false]);
    expect(mockWrites).toEqual([PATH, LIVE]);
  });
  test('a refused call is kept, not tried again, rests 30 minutes and loses nothing already logged', async () => {
    await pull(80);
    const rows = JSON.parse(mockFiles.get(PATH)).rows;
    mockGet.mockReset(); mockGet.mockRejectedValue(Object.assign(new Error('PropFinder 429 for /NHL/odds'), { status: 429 }));
    expect(await pull(70)).toMatchObject({ ok: false, pulled: false, error: 'PropFinder 429 for /NHL/odds' });
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockFiles.get(PATH)).rows).toEqual(rows);
    expect(await pull(50)).toMatchObject({ ok: true, pulled: false });
    expect(mockGet).toHaveBeenCalledTimes(1);
    await pull(39);
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
  test('the pattern and the board are read at the first read alone, whatever is refitted after', async () => {
    await pull(300);
    const pats = () => Object.fromEntries(Object.entries(JSON.parse(mockFiles.get(PATH)).rows).map(([k, r]) => [k, r.pat]));
    const first = pats();
    expect(first['1|sog|2.5']).toMatchObject({ mark: 's3', p: 0.4, filled: true, rule: 'a', board: 0.44, builtThrough: '2026-12-20' });
    expect(first['1|goal|0.5']).toMatchObject({ mark: 'g1', p: 0.3, board: 0.28 });
    mockPatterns.mockResolvedValue({ rules: { builtThrough: '2026-12-27' }, games: [{ sides: [{ skaters: [{ id: 1, pills: { s3: { p: 0.9, selected: false, rule: 'b' } } }] }] }] });
    await pull(80);
    expect(pats()).toEqual(first);
    expect(mockPatterns).toHaveBeenCalledTimes(1);
  });
  test('storage that cannot be read is an error, never an empty night written over the log', async () => {
    await pull(300); mockWrites.length = 0; mockRead = 'storage read failed';
    await expect(pull(80)).rejects.toThrow('storage read failed');
    expect(mockWrites).toEqual([]);
  });
});

test('the lineup status: the snapshot keys its players by name; a goalie by RotoWire’s starter', () => {
  const read = statusReader({ games: { 1: { teams: { PIT: { players: { 'sidney crosby': { id: 2 } } } } } } }, { teams: { PIT: { goalie: { name: 'S. Murashov', status: 'confirmed' } }, BUF: { goalie: { name: 'Alex Lyon' } } } });
  expect(read({ gameId: 1, team: 'PIT', id: 2, market: 'sog' })).toBe('in the lineup');
  expect(read({ gameId: 1, team: 'PIT', id: 1, market: 'sog' })).toBe('not in the lineup');
  expect(read({ gameId: 1, team: 'BUF', id: 4, market: 'sog' })).toBe('no lineup yet');
  expect(read({ team: 'PIT', name: 'Sergei Murashov', market: 'saves' })).toBe('confirmed starter');
  expect(read({ team: 'BUF', name: 'Ukko-Pekka Luukkonen', market: 'saves' })).toBe('another goalie named');
});

describe('the page’s route', () => {
  const get = (q = '') => GET(new Request(`https://ideareels.io/api/nhl/data/price-gap${q}`));
  test('refuses a caller who is not signed in, and a bad date', async () => {
    mockAuth.mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) });
    expect((await get()).status).toBe(401);
    mockAuth.mockResolvedValue({ ok: true });
    expect((await get('?from=x')).status).toBe(400);
  });
  test('a store failure is an error, never "no gaps"', async () => {
    mockRead = 'storage read failed';
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: 'price_gap_failed' });
  });
  test('a night before the start date is listed tonight but not in the record; a started game is off the list', async () => {
    await pull(300);
    const open = await priceGapPage({ now: at(200) });
    expect(open.tonight).toMatchObject({ logged: true, games: 1, toStart: 1 });
    expect(open.report.verdict.state).toBe('locked');
    const shut = await priceGapPage({ now: at(-5) });
    expect([shut.tonight.gaps, shut.tonight.others]).toEqual([[], []]);
    expect(await loadGapLog(DATE)).not.toBeNull();
  });
});
