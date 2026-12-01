/**
 * @jest-environment node
 */
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { makeDom, propsOf, findAll, sleep } from '../test-support/mini-dom';
import { failText } from '../components/picks/Sources';

// The Data sources panel (components/picks/Sources.jsx) mounted under a page that holds the date as NbaApp does.

describe('a failed request’s reason', () => {
  test('a re-read that cannot run says why (the route answers 409 with the reason on the sheet)', () => {
    expect(failText({ ok: false, sheet: { id: 's1', error: 'The PDF is not stored for this sheet' } }, 409)).toBe('The PDF is not stored for this sheet');
  });
  test('the route’s own words come first, then a batch’s first error, then the status', () => {
    expect(failText({ detail: 'd', error: 'e', sheet: { error: 's' } }, 500)).toBe('d');
    expect(failText({ error: 'e', sheet: { error: 's' } }, 500)).toBe('e');
    expect(failText({ results: [{ ok: true }, { error: 'r' }] }, 500)).toBe('r');
    expect(failText(null, 524)).toBe('Request failed (524)');
  });
});

let root = null;
let act = null;
afterEach(async () => {
  if (root) await act(async () => { root.unmount(); });
  root = null;
});

const statusOf = (date, players) => ({ sheets: [], propfinder: { configured: true, file: players ? { at: `${date}T15:00:00Z`, players, withProps: 1, withGames: 1, defenseTeams: 30 } : null }, schedule: null, results: 0 });

/** `delay(path, date, nth)` ms per answer; the status of a date lists `pulled[date]` players once its pull has answered. */
async function mount({ delay = () => 1, withStamp = false } = {}) {
  jest.resetModules();
  const { doc, win, container } = makeDom({ pathname: '/nba', hash: '#sources' });
  Object.assign(global, { window: win, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
  // react-dom reads a global `navigator` as it loads: Node 21+ has one, Node 20 (CI) does not.
  if (typeof globalThis.navigator === 'undefined') global.navigator = win.navigator;
  const calls = [];
  const nth = {};
  const pulled = {};
  global.fetch = async (url) => {
    calls.push(url);
    const [path, qs] = url.split('?');
    const date = new URLSearchParams(qs).get('date');
    await sleep(delay(path, date, (nth[path] = (nth[path] || 0) + 1)));
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (path === '/api/nba/refresh') { pulled[date] = 111; return json({ propfinder: { ok: true, players: 111, withProps: 1, withGames: 1, defenseTeams: 30 } }); }
    if (path === '/api/nba/status') return json(statusOf(date, pulled[date]));
    return json({ date });
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const NbaSources = require('@/components/nba/NbaSources').default;
  act = React.act;
  let go;
  function Page() {
    const [date, setDate] = React.useState('2026-11-29');
    const [board, setBoard] = React.useState(null);
    go = (d) => fetch(`/api/nba/picks?date=${d}`).then((r) => r.json()).then((j) => { setBoard(j); setDate(j.date); });
    return React.createElement('div', null, React.createElement('p', { id: 'date' }, date), React.createElement(NbaSources, { date, onChange: () => go(date), stamp: withStamp ? board : undefined }));
  }
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(Page)); });
  return {
    calls, container,
    wait: async (ms) => { const end = Date.now() + ms; do await act(async () => { await sleep(5); }); while (Date.now() < end); },
    click: (text) => act(async () => { propsOf(findAll(container, (n) => n.nodeName === 'BUTTON' && n.textContent.trim() === text)[0]).onClick({}); }),
    go: (d) => act(async () => { go(d); }),
    date: () => findAll(container, (n) => n.attributes.id === 'date')[0].textContent,
    of: (path) => calls.filter((c) => c.split('?')[0] === path),
  };
}

describe('the Data sources panel and the slate on the page', () => {
  test('a pull ending after the page moved to another night leaves the page and the panel on the new night', async () => {
    const t = await mount({ delay: (path) => (path === '/api/nba/refresh' ? 120 : 1) });
    await t.wait(20);
    await t.click('Pull from PropFinder now'); await t.wait(10);
    await t.go('2026-11-30'); await t.wait(30);
    expect(t.date()).toBe('2026-11-30');
    const before = t.calls.length;
    await t.wait(160);   // the pull for Nov 29 answers
    expect(t.calls.slice(before)).toEqual([]);   // no status read and no board reload for the night left
    expect(t.date()).toBe('2026-11-30');
    expect(t.container.textContent).toContain('Not pulled for this slate yet');
    expect(t.container.textContent).toMatch(/PropFinder \(November 29\): 111 players/);   // the answer names its night
  });

  test('a pull on the night shown reads the status again and reloads the board', async () => {
    const t = await mount();
    await t.wait(20);
    await t.click('Pull from PropFinder now'); await t.wait(30);
    expect(t.of('/api/nba/picks')).toEqual(['/api/nba/picks?date=2026-11-29']);
    expect(t.container.textContent).toMatch(/PropFinder: 111 players/);
    expect(t.container.textContent).toContain('Pulled ');
  });

  test('two status reads landing out of order: the night on the page is the one drawn', async () => {
    const t = await mount({ delay: (path, date) => (path === '/api/nba/status' && date === '2026-11-29' ? 80 : 1) });
    await t.go('2026-11-30'); await t.wait(30);
    await t.click('Pull from PropFinder now'); await t.wait(30);
    expect(t.container.textContent).toContain('Pulled ');
    await t.wait(80);   // Nov 29's first status read answers now
    expect(t.container.textContent).toContain('Pulled ');
  });

  test('the status is read again when the page’s board reloads (stamp)', async () => {
    const t = await mount({ withStamp: true });
    await t.wait(20);
    expect(t.of('/api/nba/status')).toHaveLength(1);
    await t.go('2026-11-29'); await t.wait(20);   // Reload: a new board, the same night
    expect(t.of('/api/nba/status')).toHaveLength(2);
    const bare = await mount();
    await bare.wait(20);
    await bare.go('2026-11-29'); await bare.wait(20);
    expect(bare.of('/api/nba/status')).toHaveLength(1);
  });
});
