import { describe, expect, test, jest } from '@jest/globals';

// The NBA player card's graph says the position he played under each bar, as the NHL card's does (Vincent, 2026-12-16:
// "can we do the same for basketball"): each night's stored file (nba/<date>/positions.json) places his game, "PF" when he
// started there, "PF·B" off the bench. The fixture is cut from the site's store: Sam Merrill's last ten games before
// 2026-12-16 (CLE) and his entry in each of those nights' files.
const FIX = require('./fixtures/nba-merrill-nights.json');

const files = new Map(); // path → JSON string
const reads = [];
const store = {
  async list(prefix) {
    const names = new Set();
    for (const p of files.keys()) if (p.startsWith(`${prefix}/`)) names.add(p.slice(prefix.length + 1).split('/')[0]);
    return { data: [...names].map((name) => ({ name })), error: null };
  },
  async download(path) {
    reads.push(path);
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

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { nightsOfGames, NIGHT_POSITIONS_VERSION } = require('../lib/nba/night-positions');
const { Bars, nightLabel, nightText } = require('../components/nba/NbaPlayerCard');
const nba = require('../lib/nba/store');

const SLOTS = ['SF', 'SF·B', 'SF·B', 'SF·B', 'SF·B', 'SG', 'SF·B', 'SF', 'PF', 'PF·B'];   // newest first, as the logs come
const labelsOf = (nights) => FIX.games.map((g) => nightLabel(nights[g.day]));

describe('each game placed by its night', () => {
  test('his ten games read the nights’ own positions, started or off the bench', () => {
    const nights = nightsOfGames(FIX.games, FIX.nights, [FIX.key]);
    expect(labelsOf(nights)).toEqual(SLOTS);
    // 2026-11-23: he started, RotoWire's five did not name him, so the night's depth chart placed him.
    expect(nights['2026-11-23']).toEqual({ pos: 'PF', starter: true, from: 'depth', slot: 'PF', depth: 3 });
    expect(nightText(nights['2026-12-15'])).toBe('Started at SF (RotoWire’s five)');
    expect(nightText(nights['2026-12-12'])).toBe('Off the bench at SF (SF4 on PropFinder’s depth chart)');
  });
  test('his normalised name finds him when the key does not; another opponent’s game places nothing', () => {
    expect(labelsOf(nightsOfGames(FIX.games, FIX.nights, ['someone else', 'sam merrill']))).toEqual(SLOTS);
    // A log dated a day late (UTC `date`, no `day`) landing on a night he played someone else: no label, not the wrong one.
    const late = [{ date: '2026-12-15', opp: 'GS', pts: 9 }];
    expect(nightsOfGames(late, FIX.nights, [FIX.key])).toEqual({});
    expect(nightsOfGames([{ day: '2026-04-10', opp: 'SA' }], FIX.nights, [FIX.key])).toEqual({});
    expect(nightLabel(null)).toBe('');
  });
});

describe('the card’s graph', () => {
  const html = (nights) => renderToStaticMarkup(React.createElement(Bars, { games: FIX.games, market: 'pts', line: 8.5, unit: 'PTS', nights }));
  test('every bar carries the night’s position; the hover says it in full', () => {
    const out = html(nightsOfGames(FIX.games, FIX.nights, [FIX.key]));
    const got = [...out.matchAll(/nhlx-hist-slot"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(got).toEqual([...SLOTS].reverse());   // oldest left
  });
  test('before the nights land the graph keeps their row and draws no label', () => {
    const out = html(null);
    expect(out).not.toContain('nhlx-hist-slot');
    expect(out).toContain('viewBox="0 0 720 244"');
  });
});

describe('the card’s second request carries the nights', () => {
  const put = (p, v) => files.set(p, JSON.stringify(v));
  const SLATE = { date: '2026-12-16' };
  put('nba/2026-12-16/schedule.json', { games: [{ id: 't1', date: '2026-12-17T00:00:00Z', away: 'CLE', home: 'BOS', final: false }], fetchedAt: new Date().toISOString() });
  const lastSeason = { day: '2026-04-10', date: '2026-04-11', opp: 'SA', season: 2025, pts: 12 };
  put('nba/2026-12-16/propfinder.json', { at: '2026-12-16T15:00:00Z', data: { players: [{ id: 1, key: FIX.key, name: FIX.name, team: FIX.team, pos: 'SG', games: [...FIX.games, lastSeason], props: [] }], depth: {} } });
  // Every night's file but 2026-11-20's: a night without one is built from its pull and box scores, none stored here.
  for (const [day, night] of Object.entries(FIX.nights)) if (day !== '2026-11-20') put(`nba/${day}/positions.json`, { version: NIGHT_POSITIONS_VERSION, date: day, ...night });

  test('part=vs → { vsPosition, nights }, last season’s game unread', async () => {
    const card = await nba.vsPositionCard(SLATE, FIX.key);
    expect(card.vsPosition).toMatchObject({ opp: 'BOS', games: 0 });
    expect(Object.keys(card.nights)).toHaveLength(9);
    expect(card.nights['2026-12-01']).toMatchObject({ pos: 'SG', starter: true, from: 'lineup' });
    expect(card.nights['2026-11-20']).toBeUndefined();
    expect(reads.some((p) => p.startsWith('nba/2026-04-10/'))).toBe(false);
  });
  test('the card’s own payload reads no night', async () => {
    reads.length = 0;
    const card = await nba.playerFor(SLATE, FIX.key);
    expect(card.games).toHaveLength(11);
    expect(reads.filter((p) => p.endsWith('/positions.json'))).toEqual([]);
  });
});
