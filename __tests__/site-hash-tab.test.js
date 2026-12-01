/**
 * @jest-environment node
 */
import { expect, test } from '@jest/globals';
import { makeDom, findAll } from '../test-support/mini-dom';

// The header's link to the open sport is a router push to the same path: Next writes the URL with history.pushState in
// an insertion effect of the push's commit (HistoryUpdater), which fires no `hashchange`. The Router below does the same.
test('a hash dropped without a hashchange (the open sport’s header link) opens the default tab at once', async () => {
  const { doc, win, container } = makeDom({ pathname: '/nfl', hash: '' });
  Object.assign(global, { window: win, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
  // react-dom reads a global `navigator` as it loads: Node 21+ has one, Node 20 (CI) does not.
  if (typeof globalThis.navigator === 'undefined') global.navigator = win.navigator;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { useHashTab } = require('@/components/site/hash-tab');
  const h = React.createElement;
  const KEYS = ['matchups', 'tds', 'passing'];
  let renders = 0;
  function App({ rsc }) {
    const [tab, mounted] = useHashTab(KEYS, 'matchups');
    renders++;
    return h('p', { id: 'tab' }, `tab=${tab} seen=${KEYS.filter(mounted).join(',')} rsc=${rsc}`);
  }
  let push;
  function Router() {
    const [st, setSt] = React.useState({ url: '/nfl', rsc: 0 });
    push = (url) => setSt((s) => ({ url, rsc: s.rsc + 1 }));
    React.useInsertionEffect(() => { const i = st.url.indexOf('#'); win.location.hash = i >= 0 ? st.url.slice(i) : ''; }, [st]);
    return h(App, { rsc: st.rsc });
  }
  const root = createRoot(container);
  const text = () => findAll(container, (n) => n.attributes.id === 'tab')[0].textContent;
  await React.act(async () => { root.render(h(Router)); });
  expect(text()).toBe('tab=matchups seen=matchups rsc=0');
  await React.act(async () => { win.location.hash = '#tds'; win.dispatchEvent({ type: 'hashchange' }); });
  expect(text()).toBe('tab=tds seen=matchups,tds rsc=0');
  await React.act(async () => { React.startTransition(() => push('/nfl')); });
  expect(win.location.hash).toBe('');
  expect(text()).toBe('tab=matchups seen=matchups,tds rsc=1');
  // A router push to a tab's hash is heard the same way.
  await React.act(async () => { React.startTransition(() => push('/nfl#passing')); });
  expect(text()).toBe('tab=passing seen=matchups,tds,passing rsc=2');
  // Settled: a render with the hash unchanged asks for no other.
  const before = renders;
  await React.act(async () => { root.render(h(Router)); });
  expect(renders - before).toBe(1);
  await React.act(async () => { root.unmount(); });
});
