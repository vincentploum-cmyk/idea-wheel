// A page's JSON read that rides out a server restart. While the server restarts (a deploy, a crash) the proxy in front
// answers with an HTML error page or the connection drops; read as JSON, Safari says "The string did not match the
// expected pattern". Those are tried again for about half a minute, then said in plain words. The site's own JSON
// answers, errors included, come back at once.
const WAITS_MS = [1500, 4000, 8000, 15000];
export const NO_ANSWER = 'the server is not answering (it may be restarting). Try again in a minute.';

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

export async function fetchJson(url, init = {}, { waits = WAITS_MS } = {}) {
  for (let i = 0; ; i++) {
    let res = null; let body;
    try {
      res = await fetch(url, init);
      body = await res.json();
    } catch {
      init.signal?.throwIfAborted();
      if (i >= waits.length) throw new Error(NO_ANSWER);
      await sleep(waits[i]);
      init.signal?.throwIfAborted();
      continue;
    }
    if (!res.ok) throw new Error(body?.detail || body?.error || `${res.status}`);
    return body;
  }
}
