/**
 * @jest-environment node
 */
import { afterEach, describe, expect, jest, test } from '@jest/globals';

// The NBA page mounted with react-dom's client on a DOM just big enough for it (no jsdom here), the routes stubbed:
// what the head's buttons, the date box and the pulls load, and in which order the answers land.
jest.mock('@/components/nhl/SiteHeader', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/SignOutButton', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/nhl/ThemeToggle', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/site/SportNav', () => ({ __esModule: true, default: () => null }));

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
    document: doc, HTMLIFrameElement: function HTMLIFrameElement() {}, navigator: { userAgent: 'node' }, location: { hash, pathname: '/nba', protocol: 'http:' }, scrollTo: noop,
    addEventListener: (k, f) => { (listeners[k] ||= new Set()).add(f); }, removeEventListener: (k, f) => { listeners[k]?.delete(f); },
    dispatchEvent: (e) => { for (const f of listeners[e.type] || []) f(e); return true; },
  };
  return { doc, win, container: doc.createElement('div') };
}
const propsOf = (node) => node[Object.keys(node).find((x) => x.startsWith('__reactProps$'))];
const findAll = (root, test) => { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 1 && test(c)) out.push(c); walk(c); } }; walk(root); return out; };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Polls the page until `ok()` holds or the deadline passes (the assertion after it then says what was on screen).
const until = async (t, ok, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end && !ok();) await t.wait(20); };
const TODAY = '2026-11-30';
const boardOf = (date) => ({ date, season: 2026, sources: { sheets: [], propfinder: null, results: 0 }, games: [{ id: `g-${date}`, away: 'LAL', home: 'DEN', date: `${date}T23:00:00Z`, final: false, state: 'pre', odds: null, sides: { LAL: { team: 'LAL', opp: 'DEN', venue: 'A', players: [], out: [] }, DEN: { team: 'DEN', opp: 'LAL', venue: 'H', players: [], out: [] } } }] });
const fbBoardOf = (date) => ({ date, games: [], count: Number(date.slice(8)), recorded: 0, priced: 0, missing: 0 });

let root = null;
let act = null;
afterEach(async () => {
  if (root) await act(async () => { root.unmount(); });
  root = null;
  jest.restoreAllMocks();
});

/**
 * Mounts NbaApp at `hash`. Each route answers after `delay(date, nth)` ms (nth counts that route's calls from 1);
 * `fail(date, nth)` makes /api/nba/picks answer 500; `refresh` is the pull's answer.
 */
async function mount({ hash = '', picksDelay = () => 1, picksFail = () => false, refreshDelay = 1, refresh = null, fbDelay = () => 1, shuffle = () => ({ players: [] }) } = {}) {
  jest.resetModules();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const { doc, win, container } = makeDom(hash);
  Object.assign(global, { window: win, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
  // react-dom reads a global `navigator` as it loads: Node 21+ has one, Node 20 (CI) does not.
  if (typeof globalThis.navigator === 'undefined') global.navigator = win.navigator;
  const calls = [];
  const nth = {};
  global.fetch = async (url) => {
    calls.push(url);
    const [path, qs] = url.split('?');
    const q = new URLSearchParams(qs || '');
    const date = q.get('date') || TODAY;
    const n = (nth[path] = (nth[path] || 0) + 1);
    const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });
    if (path === '/api/nba/picks') {
      await sleep(picksDelay(q.get('date') || '', n));
      return picksFail(q.get('date') || '', n) ? json({ error: 'board_failed', detail: 'the store did not answer' }, 500) : json(boardOf(date));
    }
    if (path === '/api/nba/refresh') { await sleep(refreshDelay); return refresh ? json(...refresh) : json({ ok: true, propfinder: { ok: true, players: 300, withProps: 120, defenseTeams: 30, depthCharts: 30 }, lineups: { live: true, fetched: true, teams: 2, confirmed: 1 } }); }
    if (path === '/api/nba/firstbasket') { await sleep(fbDelay(date, n)); return json(fbBoardOf(date)); }
    await sleep(1);
    if (path === '/api/nba/shuffle') return json({ market: q.get('market'), heights: [], ...shuffle(n) });
    return json({});
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const NbaApp = require('@/components/nba/NbaApp').default;
  act = React.act;
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(NbaApp, { email: 'a@b.c' })); });
  const panel = (id) => findAll(container, (n) => n.attributes.id === id)[0];
  const tab = (hash || '#matchups').slice(1);
  const btn = (text, id = tab) => findAll(panel(id), (n) => n.nodeName === 'BUTTON' && n.textContent.trim() === text)[0];
  return {
    calls, win, panel, btn,
    // In steps: act flushes its updates when its scope ends, and an effect's fetch starts only then.
    wait: async (ms) => { const end = Date.now() + ms; do await act(async () => { await sleep(5); }); while (Date.now() < end); },
    click: (text, id = tab) => act(async () => { const p = propsOf(btn(text, id)); if (p.disabled) throw new Error(`${text} is disabled`); p.onClick({}); }),
    pick: (d) => act(async () => { propsOf(findAll(panel(tab), (n) => n.nodeName === 'INPUT' && n.attributes.type === 'date')[0]).onChange({ target: { value: d } }); }),
    disabled: (text) => !!propsOf(btn(text)).disabled,
    head: () => findAll(panel(tab), (n) => n.attributes.class === 'nhlx-today-date')[0]?.textContent || null,
    of: (path) => calls.filter((c) => c.split('?')[0] === path),
  };
}

describe('the NBA page head', () => {
  test('of two loads in flight the newer wins, and the slower one does not clear Loading…', async () => {
    // Wide margins (hundreds of ms): under a loaded full run the renders themselves take tens of ms.
    const t = await mount({ picksDelay: (d) => (d === '2026-12-05' ? 800 : 5) });
    await t.wait(50);
    await t.pick('2026-12-05'); await t.wait(2);
    await t.pick('2026-12-06');
    // Waited for, not timed: on a busy runner the renders alone can take longer than a fixed sleep.
    await until(t, () => t.head() === 'Sunday, December 6');
    expect(t.head()).toBe('Sunday, December 6');
    await t.wait(900);   // Dec 5 answers now
    expect(t.head()).toBe('Sunday, December 6');
    await until(t, () => !t.disabled('Reload'));
    expect(t.disabled('Reload')).toBe(false);
  });

  test('a superseded load that answers first is not drawn and does not end Loading…', async () => {
    const t = await mount({ picksDelay: (d) => ({ '2026-12-05': 500, '2026-12-06': 2500 }[d] || 1) });
    await t.wait(50);
    // Dec 5's answer must land after Dec 6 is picked: at 20 ms a busy runner drew it first, rightly.
    await t.pick('2026-12-05');
    await t.pick('2026-12-06'); await t.wait(700);   // Dec 5 has answered, the newest (Dec 6) has not
    expect(t.head()).toBe('Monday, November 30');
    expect(t.btn('Loading…')).toBeTruthy();
    await until(t, () => t.head() === 'Sunday, December 6', 4000);
    expect(t.head()).toBe('Sunday, December 6');
    expect(t.btn('Reload')).toBeTruthy();
  });

  for (const [button, label] of [['Pull PropFinder', 'PropFinder'], ['Pull lineups', 'RotoWire']]) {
    test(`${button} ending after the day was changed leaves the page on the new day`, async () => {
      const t = await mount({ refreshDelay: 150 });
      await t.wait(50);
      expect(t.head()).toBe('Monday, November 30');
      await t.click(button); await t.wait(10);
      await t.click('›'); await t.wait(30);
      expect(t.head()).toBe('Tuesday, December 1');
      await t.wait(200);   // the pull answers
      expect(t.head()).toBe('Tuesday, December 1');
      expect(t.of('/api/nba/picks')).toEqual(['/api/nba/picks', '/api/nba/picks?date=2026-12-01']);
      expect(t.of('/api/nba/refresh')[0]).toContain(`date=${TODAY}`);
      // Its answer names the night it was for.
      expect(t.panel('matchups').textContent).toMatch(new RegExp(`${label} \\(.*30\\): `));
    });

    test(`${button} on the day shown reloads that day`, async () => {
      const t = await mount({ refreshDelay: 20 });
      await t.wait(50);
      await t.click(button); await t.wait(60);
      expect(t.of('/api/nba/picks')).toEqual(['/api/nba/picks', `/api/nba/picks?date=${TODAY}`]);
      expect(t.panel('matchups').textContent).toMatch(new RegExp(`${label}: `));
    });
  }

  test('a pull ending while the next day still loads does not send the page back', async () => {
    const t = await mount({ refreshDelay: 60, picksDelay: (d) => (d === '2026-12-01' ? 150 : 5) });
    await t.wait(50);
    await t.click('Pull PropFinder'); await t.wait(10);
    await t.click('›'); await t.wait(300);
    expect(t.head()).toBe('Tuesday, December 1');
    expect(t.of('/api/nba/picks')).toEqual(['/api/nba/picks', '/api/nba/picks?date=2026-12-01']);
  });

  test('after a failed first load Reload stays open and asks for today again', async () => {
    const t = await mount({ picksFail: (d, n) => n === 1 });
    await t.wait(50);
    expect(t.panel('matchups').textContent).toContain('Couldn’t load the slate');
    expect(t.disabled('Reload')).toBe(false);
    expect(t.disabled('›')).toBe(true);
    expect(t.disabled('Pull PropFinder')).toBe(true);
    await t.click('Reload'); await t.wait(20);
    expect(t.of('/api/nba/picks')).toEqual(['/api/nba/picks', '/api/nba/picks']);
    expect(t.head()).toBe('Monday, November 30');
    expect(t.panel('matchups').textContent).not.toContain('Couldn’t load the slate');
  });

  // Every tab's head carries the pulls: their answer shows under it on each (as on Games, the stat tabs and Data sources).
  for (const id of ['big', 'out', 'firstbasket']) {
    test(`#${id} shows a failed pull's answer and the slate's load error`, async () => {
      const t = await mount({ hash: `#${id}`, refresh: [{ error: 'propfinder_failed', detail: 'PropFinder answered 401' }, 502] });
      await t.wait(50);
      await t.click('Pull PropFinder'); await t.wait(20);
      expect(t.panel(id).textContent).toContain('PropFinder: PropFinder answered 401');
      const f = await mount({ hash: `#${id}`, picksFail: () => true });
      await f.wait(50);
      expect(f.panel(id).textContent).toContain('Couldn’t load the slate');
    });
  }
});

describe('what the page re-reads when its board reloads', () => {
  test('the five shuffles are read again with every load of the board, the new payload replacing the old', async () => {
    const t = await mount({ shuffle: (n) => ({ players: n <= 5 ? [] : [{ key: 'x' }] }) });
    await t.wait(50);
    expect(t.of('/api/nba/shuffle')).toHaveLength(5);
    await t.click('Reload'); await t.wait(20);
    expect(t.of('/api/nba/shuffle')).toHaveLength(10);
    await t.click('Pull PropFinder'); await t.wait(20);
    expect(t.of('/api/nba/shuffle')).toHaveLength(15);
    expect(t.of('/api/nba/shuffle').slice(5).every((u) => u.includes(`date=${TODAY}`))).toBe(true);
  });

  test('useNbaShuffles keeps the night’s payloads until each new one lands, then holds the new', async () => {
    const t = await mount({ hash: '#guide', picksFail: () => true });   // the page's own reads out of the way
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const { useNbaShuffles } = require('@/components/nba/NbaGames');
    let version = 1;
    global.fetch = async () => { const v = version; await sleep(5); return { ok: true, json: async () => ({ players: v === 1 ? [] : [{ key: 'x' }], v }) }; };
    const seen = [];
    let got = null;
    function Harness({ date, board }) { got = useNbaShuffles(date, board); seen.push(Object.keys(got).length); return null; }
    const own = createRoot(t.win.document.createElement('div'));
    await act(async () => { own.render(React.createElement(Harness, { date: TODAY, board: {} })); });
    await t.wait(30);
    expect(got.pts.v).toBe(1);
    version = 2; seen.length = 0;
    await act(async () => { own.render(React.createElement(Harness, { date: TODAY, board: {} })); });   // a reload: a new board, the same night
    await t.wait(30);
    expect(got.pts).toMatchObject({ v: 2, players: [{ key: 'x' }] });
    expect(seen.every((n) => n === 5)).toBe(true);
    await act(async () => { own.unmount(); });
  });

  test('First basket is read again on Reload and after a pull, without the backfill', async () => {
    const t = await mount({ hash: '#firstbasket' });
    await t.wait(50);
    expect(t.of('/api/nba/firstbasket')).toEqual([`/api/nba/firstbasket?date=${TODAY}`]);
    await t.click('Pull PropFinder'); await t.wait(20);
    await t.click('Reload'); await t.wait(20);
    expect(t.of('/api/nba/firstbasket')).toEqual([`/api/nba/firstbasket?date=${TODAY}`, `/api/nba/firstbasket?date=${TODAY}&backfill=0`, `/api/nba/firstbasket?date=${TODAY}&backfill=0`]);
    await t.click('›'); await t.wait(20);
    expect(t.of('/api/nba/firstbasket').at(-1)).toBe('/api/nba/firstbasket?date=2026-12-01');   // a new night: the backfill again
  });

  test('First basket: a slow answer for the night just left does not overwrite the new night', async () => {
    const t = await mount({ hash: '#firstbasket', fbDelay: (d) => (d === TODAY ? 150 : 5) });
    await t.wait(50);   // Nov 30's first-basket read is still out
    await t.click('›'); await t.wait(30);
    expect(t.panel('firstbasket').textContent).toContain('1 starters');
    await t.wait(200);
    expect(t.panel('firstbasket').textContent).toContain('1 starters');
    expect(t.panel('firstbasket').textContent).not.toContain('30 starters');
  });

  test('First basket: the night just left is not drawn while the new one loads', async () => {
    const t = await mount({ hash: '#firstbasket', fbDelay: (d) => (d === TODAY ? 1 : 600) });
    const shows = (x) => t.panel('firstbasket').textContent.includes(x);
    await until(t, () => shows('30 starters'));
    expect(t.panel('firstbasket').textContent).toContain('30 starters');
    await t.click('›'); await until(t, () => t.head() === 'Tuesday, December 1');
    expect(t.head()).toBe('Tuesday, December 1');
    expect(t.panel('firstbasket').textContent).not.toContain('30 starters');
    await until(t, () => shows('1 starters'));
    expect(t.panel('firstbasket').textContent).toContain('1 starters');
  });
});
