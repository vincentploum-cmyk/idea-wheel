/**
 * @jest-environment node
 */
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { makeDom, propsOf, findAll, sleep } from '../test-support/mini-dom';

// The NFL page mounted with react-dom's client (as __tests__/nba-app-reload.test.js mounts the NBA's), the routes
// stubbed: what the head's buttons load, and in which order the answers land.
jest.mock('@/components/nhl/SiteHeader', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/SignOutButton', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/ThemeToggle', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/site/SportNav', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nfl/NflBoards', () => ({ __esModule: true, NflMatchups: () => null, NflList: () => null, NflBigGames: () => null, NflTightEnds: () => null }));

const boardOf = (week, games = 1) => ({ season: 2026, week, type: 2, games: Array.from({ length: games }, (_, i) => ({ id: `g${week}-${i}`, date: '2026-11-22T18:00Z', away: 'LAR', home: 'SEA', final: false })), sources: { sheets: [], propfinder: null } });

let root = null;
let act = null;
afterEach(async () => {
  if (root) await act(async () => { root.unmount(); });
  root = null;
  jest.restoreAllMocks();
});

/** Mounts NflApp at `hash`; this week is 12. `picksDelay(week, nth)` / `picksFail(week, nth)` per /api/nfl/picks call (week '' = this week). */
async function mount({ hash = '', picksDelay = () => 1, picksFail = () => false, refreshDelay = 1, games = () => 1 } = {}) {
  jest.resetModules();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const { doc, win, container } = makeDom({ hash, pathname: '/nfl' });
  Object.assign(global, { window: win, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
  // react-dom reads a global `navigator` as it loads: Node 21+ has one, Node 20 (CI) does not.
  if (typeof globalThis.navigator === 'undefined') global.navigator = win.navigator;
  const calls = [];
  const nth = {};
  global.fetch = async (url) => {
    calls.push(url);
    const [path, qs] = url.split('?');
    const q = new URLSearchParams(qs || '');
    const week = q.get('week') || '';
    const n = (nth[path] = (nth[path] || 0) + 1);
    const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });
    if (path === '/api/nfl/picks') {
      await sleep(picksDelay(week, n));
      return picksFail(week, n) ? json({ error: 'board_failed', detail: 'the store did not answer' }, 500) : json(boardOf(Number(week) || 12, games(n)));
    }
    if (path === '/api/nfl/refresh') { await sleep(refreshDelay); return json({ ok: true, injuries: { fetched: true, fetchedAt: '2026-11-22T15:00:00Z', rows: 300 }, changes: { counts: {} }, schedule: { games: 14, finals: 0, resultsStored: 0 } }); }
    await sleep(1);
    return json({});
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const NflApp = require('@/components/nfl/NflApp').default;
  act = React.act;
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(NflApp, { email: 'a@b.c' })); });
  const panel = (id) => findAll(container, (n) => n.attributes.id === id)[0];
  const tab = (hash || '#matchups').slice(1);
  const btn = (text) => findAll(panel(tab), (n) => n.nodeName === 'BUTTON' && n.textContent.trim() === text)[0];
  return {
    calls, btn,
    wait: async (ms) => { const end = Date.now() + ms; do await act(async () => { await sleep(5); }); while (Date.now() < end); },
    click: (text) => act(async () => { const p = propsOf(btn(text)); if (p.disabled) throw new Error(`${text} is disabled`); p.onClick({}); }),
    disabled: (text) => !!propsOf(btn(text)).disabled,
    head: () => findAll(panel(tab), (n) => n.attributes.class === 'nhlx-today-date')[0]?.textContent || null,
    text: () => panel(tab).textContent,
    of: (path) => calls.filter((c) => c.split('?')[0] === path),
  };
}
const W = (week) => `/api/nfl/picks?season=2026&week=${week}&type=2`;

describe('the NFL page head', () => {
  test('Pull injuries ending after the week was changed leaves the page on the new week and names its own', async () => {
    const t = await mount({ refreshDelay: 150 });
    await t.wait(50);
    expect(t.head()).toBe('Week 12 · 2026');
    await t.click('Pull injuries'); await t.wait(10);
    await t.click('›'); await t.wait(30);
    expect(t.head()).toBe('Week 13 · 2026');
    await t.wait(200);   // the pull answers
    expect(t.head()).toBe('Week 13 · 2026');
    expect(t.of('/api/nfl/picks')).toEqual(['/api/nfl/picks', W(13)]);
    expect(t.of('/api/nfl/refresh')[0]).toContain('week=12');
    expect(t.text()).toContain('ESPN injuries (Week 12) read ');
  });

  test('Pull injuries on the week shown reloads that week', async () => {
    const t = await mount({ refreshDelay: 20 });
    await t.wait(50);
    await t.click('Pull injuries'); await t.wait(60);
    expect(t.of('/api/nfl/picks')).toEqual(['/api/nfl/picks', W(12)]);
    expect(t.text()).toContain('ESPN injuries read ');
    expect(t.btn('Reload')).toBeTruthy();
  });

  test('a pull ending while the next week still loads does not send the page back, and Loading… holds until that week lands', async () => {
    const t = await mount({ refreshDelay: 60, picksDelay: (w) => (w === '13' ? 150 : 5) });
    await t.wait(50);
    await t.click('Pull injuries'); await t.wait(10);
    await t.click('›'); await t.wait(90);   // the pull has answered, week 13 has not
    expect(t.btn('Loading…')).toBeTruthy();
    expect(t.of('/api/nfl/picks')).toEqual(['/api/nfl/picks', W(13)]);
    await t.wait(150);
    expect(t.head()).toBe('Week 13 · 2026');
    expect(t.btn('Reload')).toBeTruthy();
  });

  test('of two loads in flight the newer is drawn, whichever answers last', async () => {
    const t = await mount({ picksDelay: (w, n) => (n === 1 ? 100 : 5), games: (n) => n });
    await t.wait(10);
    await t.click('Reload'); await t.wait(40);   // the second load has answered, the first has not
    expect(t.text()).toContain('2 games');
    expect(t.btn('Reload')).toBeTruthy();
    await t.wait(120);
    expect(t.text()).toContain('2 games');
  });

  test('after a failed first load Reload stays open and asks for this week again', async () => {
    const t = await mount({ picksFail: (w, n) => n === 1 });
    await t.wait(50);
    expect(t.text()).toContain('Couldn’t load the week');
    expect(t.disabled('Reload')).toBe(false);
    expect(t.disabled('›')).toBe(true);
    expect(t.disabled('Pull injuries')).toBe(true);
    await t.click('Reload'); await t.wait(20);
    expect(t.of('/api/nfl/picks')).toEqual(['/api/nfl/picks', '/api/nfl/picks']);
    expect(t.head()).toBe('Week 12 · 2026');
    expect(t.text()).not.toContain('Couldn’t load the week');
  });

  test('Data sources reads its status again when the board reloads', async () => {
    const t = await mount({ hash: '#sources' });
    await t.wait(50);
    expect(t.of('/api/nfl/status')).toHaveLength(1);
    await t.click('Reload'); await t.wait(30);
    expect(t.of('/api/nfl/status')).toHaveLength(2);
  });
});
