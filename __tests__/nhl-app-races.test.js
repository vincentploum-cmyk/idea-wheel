/**
 * @jest-environment node
 */
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { skaterRow } from '../lib/nhl-data/shuffle-pure';

// The NHL page and its slate panels mounted with react-dom's client on a DOM just big enough for them (no jsdom
// here, as __tests__/nba-app-reload.test.js), the routes stubbed: which answer lands on screen when two are out,
// what the first visit to Best bets loads, and which runs the browser saves.
jest.mock('@/components/nhl/SiteHeader', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/SignOutButton', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/ThemeToggle', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/site/SportNav', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/PlayerCard', () => ({ __esModule: true, PlayerCardHost: ({ children }) => children, usePlayerCard: () => () => {} }));
// NhlModel replaced by its contract (NhlModel.jsx, the loadRequest effect): a loadRequest with run !== false is run,
// then onRunComplete({ files, results, summary: { ...summarizeRun, ...meta }, runId }). `mockModel.auto` off leaves
// the runs to the test (`mockModel.complete`).
const mockModel = { requests: [], board: undefined, complete: null, auto: true };
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => function NhlModelStub({ loadRequest, onRunComplete, board, statusSlot }) {
  const React = require('react');
  mockModel.board = board;
  mockModel.complete = onRunComplete;
  React.useEffect(() => {
    if (!loadRequest?.files) return;
    mockModel.requests.push(loadRequest);
    if (!mockModel.auto || loadRequest.run === false) return;
    const date = (loadRequest.files.season?.name || '').match(/20\d{2}-\d{2}-\d{2}/)?.[0];
    onRunComplete({ files: loadRequest.files, results: [{ name: 'x' }], summary: { label: '', slateDate: date, games: [], playerCount: 1, topPicks: [], ...(loadRequest.meta || {}) }, runId: loadRequest.runId || null });
  }, [loadRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  return React.createElement('div', { className: 'model-stub' }, statusSlot);
} }));

const SIBLINGS = ['MatchupsPanel', 'FirstGoalPanel', 'PicksPanel', 'ShufflePanel', 'PatternsPanel', 'LeaguePanel', 'DefensePanel', 'DatabasePanel', 'Scorecard'];

const noop = () => {};
function makeDom(hash) {
  const doc = { nodeType: 9, nodeName: '#document', activeElement: null, addEventListener: noop, removeEventListener: noop, querySelector: () => null, documentElement: { style: { setProperty: noop } } };
  class Node {
    constructor(type, name) {
      Object.assign(this, { nodeType: type, nodeName: name, tagName: name, ownerDocument: doc, childNodes: [], parentNode: null, attributes: {}, namespaceURI: 'http://www.w3.org/1999/xhtml', nodeValue: null });
      const st = {};
      this.style = new Proxy(st, { get: (t, k) => (k === 'setProperty' ? (n, v) => { t[n] = v; } : k === 'removeProperty' ? (n) => { delete t[n]; } : t[k]), set: (t, k, v) => { t[k] = v; return true; } });
    }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
    insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); const i = this.childNodes.indexOf(ref); this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c); c.parentNode = this; return c; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    removeAttribute(k) { delete this.attributes[k]; }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    hasAttribute(k) { return k in this.attributes; }
    addEventListener() {} removeEventListener() {} focus() {} blur() {} contains() { return false; }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get nextSibling() { const s = this.parentNode ? this.parentNode.childNodes : []; return s[s.indexOf(this) + 1] || null; }
    get textContent() { return this.nodeType === 3 ? String(this.nodeValue ?? '') : this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) { if (this.nodeType === 3) { this.nodeValue = v; return; } for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (v !== '' && v != null) this.appendChild(doc.createTextNode(String(v))); }
    get value() { return this._value !== undefined ? this._value : (this.attributes.value ?? ''); }
    set value(v) { this._value = v; }
    get options() { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeName === 'OPTION') out.push(c); walk(c); } }; walk(this); return out; }
  }
  doc.createElement = (t) => new Node(1, String(t).toUpperCase());
  doc.createElementNS = (ns, t) => { const n = new Node(1, String(t)); n.namespaceURI = ns; return n; };
  doc.createTextNode = (text) => { const n = new Node(3, '#text'); n.nodeValue = text; return n; };
  doc.createComment = (text) => { const n = new Node(8, '#comment'); n.nodeValue = text; return n; };
  const listeners = {};
  const win = {
    document: doc, HTMLIFrameElement: function HTMLIFrameElement() {}, navigator: { userAgent: 'node' }, scrollTo: noop, confirm: () => true,
    addEventListener: (k, f) => { (listeners[k] ||= new Set()).add(f); }, removeEventListener: (k, f) => { listeners[k]?.delete(f); },
    dispatchEvent: (e) => { for (const f of listeners[e.type] || []) f(e); return true; },
  };
  // Setting the hash fires hashchange in a later task, as a browser does (NhlApp.loadRun opens Best bets that way).
  let h = hash;
  win.location = { pathname: '/nhl', protocol: 'http:', get hash() { return h; }, set hash(v) { h = v ? `#${String(v).replace(/^#/, '')}` : ''; setTimeout(() => win.dispatchEvent({ type: 'hashchange' }), 0); } };
  return { doc, win, container: doc.createElement('div') };
}
const propsOf = (node) => node[Object.keys(node).find((x) => x.startsWith('__reactProps$'))];
const findAll = (root, test) => { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 1 && test(c)) out.push(c); walk(c); } }; walk(root); return out; };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TODAY = '2026-11-30';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let root = null;
let act = null;
afterEach(async () => {
  if (root) await act(async () => { root.unmount(); });
  root = null;
  jest.restoreAllMocks();
});

function tools(container, calls) {
  const button = (label) => findAll(container, (n) => n.nodeName === 'BUTTON' && (n.textContent.trim() === label || n.attributes['aria-label'] === label))[0];
  const dateInput = () => findAll(container, (n) => n.nodeName === 'INPUT' && n.attributes.type === 'date' && n.attributes['aria-label'] === 'Slate date')[0];
  return {
    container, calls, button,
    // In steps: act flushes its updates when its scope ends, and an effect's fetch starts only then.
    wait: async (ms) => { const end = Date.now() + ms; do await act(async () => { await sleep(5); }); while (Date.now() < end); },
    click: (label) => act(async () => { const p = propsOf(button(label)); if (p.disabled) throw new Error(`${label} is disabled`); p.onClick({}); }),
    pick: (d) => act(async () => { propsOf(dateInput()).onChange({ target: { value: d } }); }),
    shownDate: () => propsOf(dateInput()).value,
    disabled: (label) => !!propsOf(button(label)).disabled,
    of: (path) => calls.filter((c) => c.split('?')[0] === path),
    text: () => container.textContent,
  };
}

async function start(hash) {
  jest.resetModules();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const dom = makeDom(hash);
  Object.assign(global, { window: dom.win, document: dom.doc, IS_REACT_ACT_ENVIRONMENT: true });
  // react-dom reads a global `navigator` as it loads: Node 21+ has one, Node 20 (CI) does not.
  if (typeof globalThis.navigator === 'undefined') global.navigator = dom.win.navigator;
  return dom;
}

/** One slate panel alone: its route answers `payload(date)` after `delay(date)` ms. */
async function mountPanel(name, route, payload, delay) {
  for (const m of SIBLINGS) jest.dontMock(`@/components/nhl/${m}`);
  const { container } = await start('');
  const calls = [];
  global.fetch = async (url) => {
    calls.push(url);
    const [path, qs] = url.split('?');
    const date = new URLSearchParams(qs || '').get('date') || '';
    if (path !== route) return json({ error: 'not stubbed' }, 404);
    await sleep(delay(date));
    return json(payload(date || TODAY));
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const Panel = require(`@/components/nhl/${name}`).default;
  act = React.act;
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(Panel)); });
  return tools(container, calls);
}

const slotFiles = (date) => ({ season: { name: `NHL-Goal-Matchups-${date}.xlsx`, receivedAt: `${date}T14:17:00Z` }, l5: { name: `NHL-Goal-Matchups-${date} (1).xlsx`, receivedAt: `${date}T14:17:01Z` } });
const statusOf = (date, { files = true } = {}) => ({
  date, today: TODAY,
  slots: { ...(files ? slotFiles(date) : { season: null, l5: null }), lineups: files ? { games: 6, of: 6, complete: true, fetchedAt: `${date}T23:00:00Z` } : null, boxScores: files && date < TODAY ? { games: 6, fetchedAt: `${TODAY}T14:17:00Z` } : null, hist: null, playerStats: null, rankings: null, pace: null },
  lastRefresh: null, syncToken: null, propfinder: { configured: true, last: null }, autorun: null,
});
// What Run history lists: the server's pre-game automatic runs (their autoKey is autorun.js's "auto:<md5>").
const serverRun = (date, id = `auto-${date}`) => ({ id, slateDate: date, source: 'auto', autoKey: 'auto:5f1c0d2ab3c4d5e6f7a8b9c0d1e2f3a4', createdAt: `${date}T22:40:00Z`, games: [], topPicks: [], files: { season: { name: `NHL-Goal-Matchups-${date}.xlsx` }, l5: { name: `NHL-Goal-Matchups-${date} (1).xlsx` } } });

/** The whole page at `hash`, the other tabs' panels left out. */
async function mountApp({ hash = '#model', runs = [], files = true, statusDelay = () => 1, serverDelay = 1, save = () => null, reads = null, auto = true } = {}) {
  for (const m of SIBLINGS) jest.doMock(`@/components/nhl/${m}`, () => ({ __esModule: true, default: () => null }));
  const { container, win } = await start(hash);
  Object.assign(mockModel, { requests: [], board: undefined, complete: null, auto });
  const calls = [];
  const posts = [];
  global.fetch = async (url, init) => {
    calls.push(url);
    const u = new URL(String(url), 'http://x');
    const date = u.searchParams.get('date') || '';
    if (u.pathname === '/api/nhl/runs' && init?.method === 'POST') {
      const summary = JSON.parse(init.body.get('summary'));
      posts.push(summary);
      return save(posts.length) || json({ run: { id: `browser-${posts.length}`, slateDate: summary.slateDate, createdAt: new Date().toISOString(), games: [], topPicks: [], files: {} } }, 201);
    }
    if (u.pathname === '/api/nhl/runs') return json({ runs });
    if (/^\/api\/nhl\/runs\/[^/]+\/file$/.test(u.pathname)) return new Response('x');
    if (u.pathname === '/api/nhl/data/status') { await sleep(statusDelay(date)); return json(statusOf(date || TODAY, { files })); }
    if (u.pathname === '/api/nhl/data/file') return new Response('x', { headers: { 'X-File-Name': encodeURIComponent(slotFiles(date)[u.searchParams.get('slot')]?.name || `${u.searchParams.get('slot')}.xlsx`) } });
    // By default the board names the run just saved at once, so no poll outlives its test.
    if (u.pathname === '/api/nhl/data/reads') return json(reads ? reads() : { modelRun: posts.length ? { id: `browser-${posts.length}` } : null, reads: {} });
    if (u.pathname === '/api/nhl/data/refresh') { await sleep(serverDelay); return json({ ok: true }); }
    if (u.pathname === '/api/nhl/data/propfinder/pull') { await sleep(serverDelay); return json({ ok: true, result: { games: 6, players: 240, teamTables: 12 } }); }
    return json({}, 404);
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const NhlApp = require('@/components/nhl/NhlApp').default;
  act = React.act;
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(NhlApp, { email: 'a@b.c' })); });
  return { ...tools(container, calls), posts, win, status: () => findAll(container, (n) => n.attributes.class?.startsWith('nhlx-status'))[0]?.textContent || '' };
}

describe('a slate panel with two dates asked for', () => {
  const PANELS = [
    ['PicksPanel', '/api/nhl/data/picks', (date) => ({ date, games: [], source: 'model' })],
    ['FirstGoalPanel', '/api/nhl/data/firstgoal', (date) => ({ date, games: [], count: 0, recorded: 0 })],
    ['ShufflePanel', '/api/nhl/data/shuffle', (date) => ({ date, games: [], source: 'model', bestRead: { bars: {} } })],
  ];
  for (const [name, route, payload] of PANELS) {
    test(`${name}: the first load answering after a picked date does not put today back`, async () => {
      const t = await mountPanel(name, route, payload, (d) => (d ? 10 : 120));
      await t.pick('2026-11-29'); await t.wait(60);
      expect(t.shownDate()).toBe('2026-11-29');
      await t.wait(150);   // today's answer lands now
      expect(t.shownDate()).toBe('2026-11-29');
      expect(t.of(route)).toEqual([route, `${route}?date=2026-11-29`]);
    });

    test(`${name}: an earlier pick answering first is not drawn and does not release the arrows`, async () => {
      const t = await mountPanel(name, route, payload, (d) => ({ '2026-11-02': 40, '2026-11-28': 150 }[d] || 1));
      await t.wait(30);
      await t.pick('2026-11-02');
      await t.pick('2026-11-28'); await t.wait(80);   // Nov 2 has answered, the newest (Nov 28) has not
      expect(t.shownDate()).toBe(TODAY);
      expect(t.disabled('Previous day')).toBe(true);
      await t.wait(150);
      expect(t.shownDate()).toBe('2026-11-28');
      expect(t.disabled('Previous day')).toBe(false);
    });
  }
});

describe('the shuffle’s two bars', () => {
  test('each bar counts its skaters with the read the scorecard rates best for that bar', async () => {
    const day = (i) => `2026-10-${String(8 + i).padStart(2, '0')}`;
    // Eight games this season with a goal in three (λ 0.375, 31% for a goal); the board reads him at λ 0.55 (42%).
    const cur = [[4, 0], [2, 0], [5, 1], [3, 0], [1, 0], [4, 1], [2, 0], [6, 1]].map(([sog, g], i) => ({ date: day(i), sog, g, icf: sog * 1.8, iscf: 1.5, toi: 17 }));
    const cand = { id: 7, name: 'David Pastrnak', team: 'BOS', opp: 'DET', venue: 'H', pos: 'RW', line: 1, lamS: 4.2, lamG: 0.55, source: 'model', study: { lamS: 3.9, p3: 0.7, p4: 0.5, p1g: 0.4 } };
    const verdict = (best) => ({ best, n: 400, ranked: [best], scores: { [best]: { brier: 0.2, n: 400 }, model: { brier: 0.21, n: 400 } } });
    const payload = (date) => ({ date, source: 'model', games: [{ id: 1, startTimeUTC: `${date}T23:00:00Z`, final: false, skaters: [skaterRow(cand, { cur })] }], bestRead: { bars: { sog: verdict('model'), g: verdict('season') } } });
    const t = await mountPanel('ShufflePanel', '/api/nhl/data/shuffle', payload, () => 1);
    await t.wait(30);
    const goalsCount = () => findAll(t.container, (n) => n.attributes.class === 'ir-sh-bar-count')[1].textContent;
    // The Shots bar is the active one and its read is the board's λ; the Goals bar's own read is his season.
    expect(goalsCount()).toBe('0 of 1 at 35%+');
    await t.click('Goals');
    expect(goalsCount()).toBe('0 of 1 at 35%+');
  });
});

describe('Best bets, the data panel and the run on screen', () => {
  test('“Open slate” as the first visit to Best bets keeps the opened run: today’s automatic slate is not loaded over it', async () => {
    const t = await mountApp({ hash: '#history', runs: [serverRun('2026-11-20', 'run-of-nov-20')] });
    await t.wait(30);
    await t.click('Open slate'); await t.wait(80);
    expect(t.win.location.hash).toBe('#model');
    expect(mockModel.requests.map((r) => r.runId)).toEqual(['run-of-nov-20']);
    expect(t.posts).toEqual([]);
    // The panel shows the opened slate's date and status, and sends the model nothing.
    expect(t.of('/api/nhl/data/status')).toEqual(['/api/nhl/data/status?date=2026-11-20']);
    expect(t.shownDate()).toBe('2026-11-20');
    expect(t.of('/api/nhl/data/file')).toEqual([]);
  });

  test('a first visit to Best bets with no run opened loads and runs today’s slate', async () => {
    const t = await mountApp();
    await t.wait(60);
    expect(mockModel.requests.map((r) => [r.run, r.runId])).toEqual([[true, null]]);
    expect(t.posts.map((s) => [s.slateDate, s.source])).toEqual([[TODAY, 'auto']]);
    expect(t.status()).toBe('Saved to run history');
  });

  test('a past slate is run for viewing and not saved as that date’s run', async () => {
    const t = await mountApp({ runs: [serverRun(TODAY), serverRun('2026-11-29')] });
    await t.wait(60);
    expect(t.posts).toHaveLength(1);
    await t.click('Previous day'); await t.wait(60);
    expect(mockModel.requests.at(-1)).toMatchObject({ run: true, runId: null, meta: { noSave: true, source: 'auto' } });
    expect(t.posts).toHaveLength(1);   // nothing POSTed for Nov 29
    expect(t.status()).toBe('Past slate: shown, not saved');
    expect(mockModel.board).toBeNull();
  });

  test('a save that answers after the next run is on screen joins Run history and leaves the screen to that run', async () => {
    const t = await mountApp({ files: false, auto: false, save: (n) => (n === 1 ? sleep(150).then(() => json({ run: { id: 'run-A', slateDate: TODAY, games: [], topPicks: [], files: {} } }, 201)) : null) });
    await t.wait(30);
    const runOf = (label, slateDate, meta = {}) => ({ files: { season: new File(['x'], `NHL-Goal-Matchups-${slateDate}.xlsx`), l5: new File(['x'], `NHL-Goal-Matchups-${slateDate} (1).xlsx`) }, results: [{ name: label }], summary: { label, slateDate, games: [], playerCount: 1, topPicks: [], ...meta }, runId: null });
    let saving;
    await act(async () => { saving = mockModel.complete(runOf('run A', TODAY)); });   // its save is still out
    await act(async () => { await mockModel.complete(runOf('run B', '2026-11-29', { noSave: true })); });
    expect(t.status()).toBe('Past slate: shown, not saved');
    await act(async () => { await saving; });
    await t.wait(30);
    expect(t.posts).toHaveLength(1);
    expect(t.status()).toBe('Past slate: shown, not saved');   // not "Saved to run history" over run B
    expect(mockModel.board).toBeNull();                          // run A's board is not drawn over run B's rows
  });

  test('a board poll still out for the previous run is not applied to the next run', async () => {
    let known = false;
    const t = await mountApp({ files: false, auto: false, save: (n) => (n === 1 ? json({ run: { id: 'run-A', slateDate: TODAY, games: [], topPicks: [], files: {} } }, 201) : json({ error: 'save_failed', detail: 'storage unavailable' }, 500)), reads: () => (known ? { modelRun: { id: 'run-A' }, reads: { 'EDM|connor mcdavid': { p1g: 0.3 } } } : { modelRun: null, reads: {} }) });
    await t.wait(30);
    const runOf = (label) => ({ files: { season: new File(['x'], `NHL-Goal-Matchups-${TODAY}.xlsx`), l5: new File(['x'], `NHL-Goal-Matchups-${TODAY} (1).xlsx`) }, results: [{ name: label }], summary: { label, slateDate: TODAY, games: [], playerCount: 1, topPicks: [] }, runId: null });
    await act(async () => { await mockModel.complete(runOf('run A')); });
    await t.wait(30);
    expect(mockModel.board).toMatchObject({ state: 'loading', runId: 'run-A' });   // asked again in 5 s
    await act(async () => { await mockModel.complete(runOf('run B')); });   // its save fails
    await t.wait(30);
    expect(t.status()).toContain('Not saved');
    known = true;
    await t.wait(5300);   // run A's next ask would land here
    expect(mockModel.board).toBeNull();
  }, 20000);

  for (const [label, route] of [['Refresh NHL data', '/api/nhl/data/refresh'], ['Pull from PropFinder now', '/api/nhl/data/propfinder/pull']]) {
    test(`${label} answering after another date was picked leaves the panel on the new date`, async () => {
      const t = await mountApp({ files: false, serverDelay: 120 });
      await t.wait(40);
      await t.click(label); await t.wait(10);
      await t.pick('2026-12-05'); await t.wait(40);
      expect(t.shownDate()).toBe('2026-12-05');
      await t.wait(200);   // the server call answers now
      expect(t.of(route)).toEqual([`${route}?date=${TODAY}`]);
      expect(t.of('/api/nhl/data/status')).toEqual(['/api/nhl/data/status', '/api/nhl/data/status?date=2026-12-05']);
      expect(t.shownDate()).toBe('2026-12-05');
      expect(t.disabled('Previous day')).toBe(false);
    });

    test(`${label} on the date shown reloads that date`, async () => {
      const t = await mountApp({ files: false, serverDelay: 10 });
      await t.wait(40);
      await t.click(label); await t.wait(80);
      expect(t.of('/api/nhl/data/status')).toEqual(['/api/nhl/data/status', `/api/nhl/data/status?date=${TODAY}`]);
      expect(t.disabled('Previous day')).toBe(false);
    });
  }
});
