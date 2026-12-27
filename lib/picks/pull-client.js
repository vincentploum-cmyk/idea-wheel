// The page's side of a PropFinder pull (lib/picks/pull-job.js): start it, then ask every few seconds until it is done.
// A route that does not run it in the background (the NFL's) answers with the finished pull, returned as it is.
import { fetchJson } from '../fetch-json';

const EVERY_MS = 4000;
const LIMIT_MS = 8 * 60 * 1000;
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The refresh route's answer ({ propfinder: … }) once the pull is over; throws with the reason when it failed. */
export async function pullPropfinder(base, query, { every = EVERY_MS, limit = LIMIT_MS } = {}) {
  const res = await fetch(`${base}/refresh?only=propfinder&${query}&force=1&background=1`, { method: 'POST', cache: 'no-store' });
  const first = await res.json().catch(() => null);
  if (!res.ok || !first) throw new Error(first?.detail || first?.error || `Request failed (${res.status})`);
  if (!first.started) return first;
  for (const from = Date.now(); Date.now() - from < limit;) {
    await sleep(every);
    const { job } = await fetchJson(`${base}/refresh?only=pull-status&${query}`, { cache: 'no-store' });
    if (!job) throw new Error('the server restarted before the pull finished. Pull again.');
    if (job.running) continue;
    if (job.error) throw new Error(job.error);
    return job.result;
  }
  throw new Error('still running after 8 minutes. Reload the page to see whether it landed.');
}
