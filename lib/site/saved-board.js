// The last board a page opened on, kept in the browser (Cache Storage), so the next open draws it at once and asks the
// server only whether it changed (lib/site/tagged-json.js: an empty 304 when it did not).
// A copy is drawn only on the Eastern day it was saved (yesterday's plays never stand in for tonight's) and only by the
// build that saved it (a deploy may change a board's shape). One copy a page; signing out drops them all.
const CACHE = 'ir-boards';
const BUILD = process.env.NEXT_PUBLIC_COMMIT_SHA || 'dev';
const keyUrl = (name) => `/__saved/${name}`;
const dayET = (at = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
// Absent in an insecure context, and refused by some private windows: the page then loads as it always did.
const storage = () => (typeof caches === 'undefined' ? null : caches);

export async function clearSaved() {
  try { await storage()?.delete(CACHE); } catch { /* storage off */ }
}

/** The saved copy's tag and time (its body still unread: `json()`), or null. */
async function readSaved(name) {
  try {
    const res = await (await storage()?.open(CACHE))?.match(keyUrl(name));
    if (!res) return null;
    const at = Number(res.headers.get('x-saved-at'));
    if (res.headers.get('x-build') !== BUILD || !at || dayET(at) !== dayET()) return null;
    return { at, tag: res.headers.get('x-tag'), json: () => res.json() };
  } catch { return null; }
}

async function writeSaved(name, body, tag) {
  try {
    const cache = await storage()?.open(CACHE);
    if (!cache) { await body.cancel(); return; }
    await cache.put(keyUrl(name), new Response(body, { headers: { 'Content-Type': 'application/json', 'x-tag': tag, 'x-saved-at': String(Date.now()), 'x-build': BUILD } }));
  } catch { /* storage off or full: the next open loads it */ }
}

/**
 * A page's board reads. `load(url, { first, onSaved })` resolves to the board, the very object it handed out last when the
 * server says nothing changed (so setting it again draws nothing). `first` marks the page's opening read (today's board):
 * its answer is the one saved, and a saved copy goes to `onSaved(board, at)` when it is ready before the server's answer.
 */
export function boardLoader(name) {
  let last = null;   // { tag, board }: the last answer
  return async function load(url, { first = false, onSaved = null } = {}) {
    const saved = first && !last ? await readSaved(name) : null;
    let answered = false;
    // The body is read while the server is asked: `held` resolves to what a 304 would mean.
    const held = saved
      ? saved.json().then((board) => { if (!answered) onSaved?.(board, saved.at); return { tag: saved.tag, board }; }).catch(() => null)
      : Promise.resolve(last);
    const tag = saved?.tag || last?.tag;
    try {
      let res = await fetch(url, { cache: 'no-store', headers: tag ? { 'If-None-Match': tag } : {} });
      if (res.status === 304) {
        const same = await held;
        if (same) { last = same; return same.board; }
        res = await fetch(url, { cache: 'no-store' });   // the saved copy could not be read after all
      }
      if (res.status === 401 || res.status === 403) await clearSaved();
      const newTag = res.headers.get('etag');
      if (res.ok && first && newTag) writeSaved(name, res.clone().body, newTag);
      const board = await res.json();
      if (!res.ok) throw new Error(board.detail || board.error || `${res.status}`);
      answered = true;
      if (newTag) last = { tag: newTag, board };
      return board;
    } catch (err) {
      await held;   // the saved copy is drawn first, then the page says the read failed
      throw err;
    }
  };
}
