import { describe, expect, test, jest } from '@jest/globals';

// The first-basket record's edges (lib/nba/store.js): a finished game ESPN has no plays for, an off day, a postponed
// game, a preseason night, and the tab's list of a finished night against the morning's.
const files = new Map(); // path → JSON string
const store = {
  async list(prefix) {
    const names = new Set();
    for (const p of files.keys()) if (p.startsWith(`${prefix}/`)) names.add(p.slice(prefix.length + 1).split('/')[0]);
    return { data: [...names].map((name) => ({ name })), error: null };
  },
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
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => store } }) }));
// ESPN answers every summary with a final box score that carries no plays.
const mockEspn = { calls: 0 };
jest.mock('../lib/picks/http', () => ({ getJson: async () => { mockEspn.calls += 1; return require('./fixtures/espn-nba-summary.json'); }, getText: async () => null }));

const nba = require('../lib/nba/store');

const put = (p, v) => files.set(p, JSON.stringify(v));
const get = (p) => JSON.parse(files.get(p));
const five = (team) => ['A', 'B', 'C', 'D', 'E'].map((n, i) => ({ name: `${team} ${n}`, key: `${team.toLowerCase()} ${n.toLowerCase()}`, espnId: `${team}${i}`, team, pos: i === 4 ? 'C' : 'G', i }));
const log = (fga) => [0, 1, 2, 3, 4].map((k) => ({ gameId: `x${k}`, date: `2026-10-0${k + 1}`, season: 2026, type: 'REG', min: 32, fga, fgm: fga / 2, pts: fga }));
const players = [...five('MIA'), ...five('ORL')];
const box = () => players.map((p) => ({ name: p.name, team: p.team, espnId: p.espnId, starter: true, played: true, min: 32, pts: 10, q1Pts: 3 }));
const opening = (scorerId) => { const s = players.find((p) => p.espnId === scorerId); return { tip: { team: 'MIA', jumpers: [{ espnId: 'MIA4', name: 'MIA E' }, { espnId: 'ORL4', name: 'ORL E' }] }, firstBasket: { espnId: s.espnId, name: s.name, team: s.team, kind: '2' }, firstPoints: null, firstShots: {} }; };
const night = (date, scorerId, extra = {}) => {
  const id = `g-${date}`;
  put(`nba/${date}/schedule.json`, { games: [{ id, date: `${date}T23:00:00Z`, away: 'MIA', home: 'ORL', final: true, ...extra }], fetchedAt: `${date}T12:00:00Z` });
  put(`nba/${date}/results/${id}.json`, { id, final: true, away: 'MIA', home: 'ORL', awayScore: 100, homeScore: 98, players: box(), opening: opening(scorerId) });
  put(`nba/${date}/propfinder.json`, { at: `${date}T15:00:00Z`, data: { players: players.map((p) => ({ id: p.key, name: p.name, key: p.key, team: p.team, pos: p.pos, games: log(18 - 3 * p.i), props: [] })), depth: null } });
};
// A preseason night (ORL E scores first), then three nights of MIA @ ORL: MIA A, MIA A, then ORL E (the least likely name).
night('2026-10-10', 'ORL4', { preseason: true });
for (const [date, scorerId] of [['2026-10-25', 'MIA0'], ['2026-10-27', 'MIA0'], ['2026-10-29', 'ORL4']]) night(date, scorerId);
const seasonSoFar = () => [{ date: '2026-10-21', ...get('nba/2026-10-21/results/nq1.json') }, ...['2026-10-25', '2026-10-27', '2026-10-29'].map((date) => ({ date, ...get(`nba/${date}/results/g-${date}.json`) }))];
// Every folder is stored before the first read (the store keeps its list of dates).
// The 21st: an opening on record (MIA B), the 1st-quarter lines missing. The 23rd: a final box score without its opening.
for (const [date, id] of [['2026-10-21', 'nq1'], ['2026-10-23', 'np1']]) put(`nba/${date}/schedule.json`, { games: [{ id, date: `${date}T23:00:00Z`, away: 'MIA', home: 'ORL', final: true }], fetchedAt: `${date}T12:00:00Z` });
put('nba/2026-10-21/results/nq1.json', { id: 'nq1', final: true, away: 'MIA', home: 'ORL', awayScore: 100, homeScore: 98, players: box().map(({ q1Pts, ...p }) => p), opening: opening('MIA1') });
put('nba/2026-10-23/results/np1.json', { id: 'np1', final: true, away: 'MIA', home: 'ORL', awayScore: 100, homeScore: 98, players: box(), storedAt: '2026-10-24T08:00:00Z' });
// An off day (Thanksgiving), then a night with one game played and one postponed.
put('nba/2026-11-26/schedule.json', { games: [], fetchedAt: '2026-11-26T12:00:00Z' });
night('2026-11-27', 'MIA0');
// A night still to be played, with a pull that carries a line (the board's Q1 badges).
put('nba/2026-12-01/schedule.json', { games: [{ id: 'g-next', date: '2026-12-02T00:00:00Z', away: 'MIA', home: 'ORL', final: false, state: 'pre' }], fetchedAt: '2026-12-01T12:00:00Z' });
put('nba/2026-12-01/propfinder.json', { at: '2026-12-01T15:00:00Z', data: { players: players.map((p) => ({ id: p.key, name: p.name, key: p.key, team: p.team, pos: p.pos, espnId: p.espnId, games: Array.from({ length: 12 }, (_, k) => ({ gameId: `y${k}`, date: `2026-11-${String(k + 1).padStart(2, '0')}`, season: 2026, type: 'REG', opp: 'NY', min: 32, pts: 18 + (k % 4), reb: 5, ast: 3, tpm: 1 })), props: [{ market: 'pts', line: 17.5, over: -110, under: -110 }] })), defense: null, injuries: { rows: [] } } });
put('nba/2026-11-27/schedule.json', { games: [...get('nba/2026-11-27/schedule.json').games, { id: 'ppd', date: '2026-11-28T00:30:00Z', away: 'BOS', home: 'NY', final: false, state: 'post', detail: 'Postponed', awayScore: 0, homeScore: 0 }] });

describe('the First basket tab on a finished night', () => {
  test('the list is the morning\'s: the night\'s own games are not on the record', async () => {
    const morning = await nba.gradeFirstBasketNight('2026-10-29', seasonSoFar());
    const tab = await nba.firstBasketFor({ date: '2026-10-29' }, { backfill: 0 });
    const rank = tab.games[0].candidates.findIndex((c) => c.name === 'ORL E') + 1;
    expect(morning.games[0].rank).toBeGreaterThan(5);
    expect(rank).toBe(morning.games[0].rank);
    expect(tab.recorded).toBe(3);                    // the 21st, the 25th and the 27th: not the 29th, not the preseason night
  });
  test('a preseason night is not on the season\'s record', async () => {
    const tab = await nba.firstBasketFor({ date: '2026-10-25' }, { backfill: 0 });
    expect(tab.recorded).toBe(1);                    // the 21st alone
    expect(tab.games[0].candidates.find((c) => c.name === 'ORL E').own?.fb || 0).toBe(0);
  });
});

describe('a finished game ESPN has no plays for', () => {
  test('is marked once, not counted as refetched, and its night is graded without it', async () => {
    const date = '2026-10-23'; const path = `nba/${date}/results/np1.json`;
    const a = await nba.firstBasketFor({ date }, { backfill: 5 });
    expect(mockEspn.calls).toBe(2);              // the 21st (its 1st-quarter lines) and the 23rd
    expect(a.refetched).toBe(0);
    expect(get(path)).toMatchObject({ opening: null, openingMissing: true, storedAt: '2026-10-24T08:00:00Z' });
    const written = files.get(path);
    const b = await nba.firstBasketFor({ date }, { backfill: 5 });
    expect(b.refetched).toBe(0);
    expect(files.get(path)).toBe(written);           // not rewritten on every load
    const graded = await nba.gradeFirstBasketNight(date, []);
    expect(graded).toMatchObject({ date, slateGames: 1, games: [] });
  });
  test('an opening already stored is kept when only the 1st-quarter lines were missing', async () => {
    const date = '2026-10-21'; const path = `nba/${date}/results/nq1.json`;
    await nba.firstBasketFor({ date }, { backfill: 5 });
    expect(get(path).opening.firstBasket.name).toBe('MIA B');
  });
});

describe('the season\'s record', () => {
  test('an off day and a postponed game do not stay "still to grade"; the night\'s played game is graded', async () => {
    const a = await nba.firstBasketResults('2026-11-30', { backfill: 20 });
    expect(a).toMatchObject({ missing: 0, waiting: 0 });
    expect(a.nights).toBe(4);                        // 25, 27, 29 and 11-27 with a game graded (the 21st has no pull, the 23rd no opening); not the preseason night, not the off day
    expect(get(nba.firstBasketResultsPath('2026-11-27'))).toMatchObject({ slateGames: 1 });
    expect(get(nba.firstBasketResultsPath('2026-11-27')).games).toHaveLength(1);
    expect(get(nba.firstBasketResultsPath('2026-10-25')).recordGames).toBe(1);   // the 21st's stored opening; the preseason night never
    expect(files.has(nba.firstBasketResultsPath('2026-11-26'))).toBe(false);     // nothing frozen for a day ESPN listed empty
    expect(files.has(nba.firstBasketResultsPath('2026-10-10'))).toBe(false);
    const b = await nba.firstBasketResults('2026-11-30', { backfill: 20 });
    expect(b).toMatchObject({ nights: 4, built: 0, missing: 0, waiting: 0 });
  });
  test('a game still to be played keeps its night waiting', async () => {
    const sched = get('nba/2026-10-27/schedule.json');
    const { writeJson } = require('../lib/nhl-store');
    await writeJson('nba/2026-10-27/schedule.json', { games: [{ ...sched.games[0], final: false, state: 'in', detail: 'Q2 5:00' }] });
    expect(await nba.gradeFirstBasketNight('2026-10-27', seasonSoFar())).toBeNull();
    await writeJson('nba/2026-10-27/schedule.json', sched);
  });
});

describe('the board with its Q1 badges', () => {
  test('the same stored night gives back the same decorated games', async () => {
    const b1 = await nba.boardFor({ date: '2026-12-01' }, { refresh: false });
    const b2 = await nba.boardFor({ date: '2026-12-01' }, { refresh: false });
    const side = b1.games[0].sides.MIA;
    expect(side.players.length).toBeGreaterThan(0);
    expect(side.players[0].q1).toBeTruthy();         // decorated: the season's stored 1st quarters are behind it
    expect(b2.games).toBe(b1.games);
  });
});
