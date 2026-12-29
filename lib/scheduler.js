// The site's own clock for the daily data jobs (lib/schedule-jobs.js): started once per server
// process by instrumentation.js, it checks every minute which job is due and runs it by calling
// the site's own refresh routes on localhost with NHL_ACTIONS_TOKEN, exactly as the GitHub
// workflows call them from outside, so a refresh takes the one path it always took. One job at a
// time (a PropFinder pull and a model run each need most of the instance's memory). Each run is
// recorded in meta/scheduler.json, read past the cache, so a restart neither repeats a slot nor
// loses one within its catch-up window, and the workflows (the backstop, `job=<id>`) can see a slot
// the server already ran or is running. Written only when a job runs, never on a tick: a write bumps the store's
// revision and drops the per-state builds.
//
// What this process wrote is the truth for it (`local`): storage can hand back the copy from before
// a write for a while, even read past the cache. On 2026-10-30 that stale copy made the scheduler
// step aside from its own claim (it re-read the file two seconds after writing it, saw the previous
// owner, and left the slot to the 15-minute retry: four jobs ran 16 minutes late), and the NFL late
// run's write, built on a copy read seconds after the NHL late run finished, wiped the NHL record,
// so the backstop ran that job again at 7 AM. Records now merge by time, the newer one kept, and the
// claim's re-read is gone: Render runs one instance, and a slot run twice in a deploy's overlap is
// one extra refresh.
import { readJson, writeJson } from './nhl-store';
import { JOBS, WATCHES, dueOf, watchDue, callsFor, slotDoneIn } from './schedule-jobs';

export const STATE_PATH = 'meta/scheduler.json';
const TICK_MS = 60 * 1000;
const FIRST_TICK_MS = 45 * 1000;          // the server is listening by then
const FIRST_WARM_MS = 5 * 1000;
const CALL_TIMEOUT_MS = 9 * 60 * 1000;

const OWNER = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

/** The records this process wrote, job id → record: never older than what storage hands back. */
const local = {};

/** A record's time: when it finished, else when it started. */
const stampOf = (rec) => Date.parse(rec?.finishedAt || rec?.startedAt || '') || 0;

/** Two copies of the state merged job by job, the newer record kept. */
export function mergeStates(a, b) {
  const jobs = { ...(a?.jobs || {}) };
  for (const [id, rec] of Object.entries(b?.jobs || {})) if (!jobs[id] || stampOf(rec) >= stampOf(jobs[id])) jobs[id] = rec;
  return { ...(a || {}), ...(b || {}), jobs };
}

// A download that failed throws (lib/nhl-store.js, after its own retries; a missing file is null): `tick` skips the
// minute and nothing is written from a state that was not read, so an outage never reads as "no job has run".
const readState = async () => mergeStates((await readJson(STATE_PATH, { fresh: true })) || { jobs: {} }, { jobs: local });

async function patchJob(id, rec) {
  local[id] = rec;
  await writeJson(STATE_PATH, await readState());
}

/** The backstop's question: did the server run this job's latest slot well, or is it running it now? A state that
 *  cannot be read answers no, so the backstop runs. */
export async function scheduledSlotDone(id, now = new Date()) {
  try { return slotDoneIn(await readState(), id, now); } catch { return null; }
}

/** What the scheduler has run, for the admin route. */
export async function schedulerState() {
  return readState();
}

/** What a refresh reply says of its PropFinder pull, { ok, error, skipped }, or null when it reports none. The routes
 *  answer 200 whatever the pull did: a pull's own call carries it as `propfinder` (NBA, NFL) or `result` (NHL), the
 *  NHL daily refresh, which pulls again itself when the last pull failed, as `result.propfinder`. */
function pullOf(path, text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const p = path.includes('only=propfinder') ? j?.propfinder ?? j?.result : j?.result?.propfinder;
  if (!p || typeof p !== 'object' || typeof p.ok !== 'boolean') return null;
  return { ok: p.ok, ...(p.error ? { error: String(p.error).slice(0, 200) } : {}), ...(p.skipped ? { skipped: String(p.skipped).slice(0, 200) } : {}) };
}

async function call(base, token, path) {
  const started = Date.now();
  try {
    const res = await fetch(`${base}${path}`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
    const text = await res.text();
    const pull = res.ok ? pullOf(path, text) : null;
    return { path, status: res.status, ms: Date.now() - started, ok: res.ok, reply: text.slice(0, 400), ...(pull ? { pull } : {}) };
  } catch (err) {
    return { path, status: 0, ms: Date.now() - started, ok: false, reply: String(err?.message || err).slice(0, 400) };
  }
}

async function runJob(job, due, { base, token, log }) {
  const startedAt = new Date().toISOString();
  // A record that cannot be stored must not cost the slot its run (a failed claim used to leave an attempt spent and
  // 15 minutes gone with no call made) nor keep the jobs after it waiting: `local` holds it for this process.
  const store = async (rec, what) => {
    try { await patchJob(job.id, rec); } catch (err) { log.error(`[scheduler] ${job.id} ${what} not stored:`, err?.message || err); }
  };
  await store({ slot: due.slot, date: due.date, attempts: due.attempt, startedAt, owner: OWNER, ok: false, running: true }, 'claim');
  log.log(`[scheduler] ${job.id} for ${due.date} (attempt ${due.attempt}) started`);
  const calls = [];
  for (const path of callsFor(job, due.date)) {
    calls.push(await call(base, token, path));
    globalThis.gc?.();
  }
  // The run's pull is the last one reported: a failed pull the daily refresh then made good is a run done, and a
  // skipped one (no games, no credentials, pulled minutes ago) carries no error.
  const pull = calls.map((c) => c.pull).filter(Boolean).at(-1);
  const ok = calls.every((c) => c.ok) && !(pull && pull.ok === false && pull.error);
  await store({ slot: due.slot, date: due.date, attempts: due.attempt, startedAt, finishedAt: new Date().toISOString(), owner: OWNER, ok, calls }, 'record');
  log[ok ? 'log' : 'error'](`[scheduler] ${job.id} for ${due.date} ${ok ? 'done' : 'failed'}: ${calls.map((c) => `${c.status}${c.pull?.error ? ` (pull: ${c.pull.error})` : ''} ${Math.round(c.ms / 1000)}s ${c.path}`).join(' · ')}`);
}

/** The watches' last looks, this process's alone (lib/schedule-jobs.js WATCHES): id → { at, date, path, status, ok, ms, reply }. */
// On globalThis: the admin route's copy of this module is not the one instrumentation.js started.
const watched = (globalThis.__ideaWatched ||= {});
export const watchesState = () => ({ ...watched });

async function runWatches({ base, token, log, now }) {
  let ran = false;
  for (const w of WATCHES) {
    const due = watchDue(w, Date.parse(watched[w.id]?.at || '') || null, now());
    if (!due) continue;
    ran = true;
    const at = now().toISOString();
    const res = await call(base, token, due.path);
    const was = watched[w.id];
    watched[w.id] = { at, date: due.date, ...res };
    // Said once when it starts failing, not every five minutes.
    if (!res.ok && (!was || was.ok)) log.error(`[scheduler] ${w.id} failed: ${res.status} ${res.reply}`);
  }
  return ran;
}

let running = false;

/** One look at the clock: every due job, one after the other. True when a job or a watch ran. */
export async function tick({ base, token, log = console, now = () => new Date() } = {}) {
  if (running) return false;
  running = true;
  let ran = false;
  try {
    for (const job of JOBS) {
      const state = await readState();
      const due = dueOf(job, state.jobs?.[job.id], now());
      if (due) { ran = true; await runJob(job, due, { base, token, log }); }
    }
    if (await runWatches({ base, token, log, now })) ran = true;
  } catch (err) {
    log.error('[scheduler] tick failed:', err);
  } finally {
    running = false;
  }
  return ran;
}

/**
 * What the pages open on, built before anyone asks: once when the server is up (a deploy starts it empty, and the first
 * start screen then waited 14 to 19 s, 2026-12-29) and again after a look that ran a job or a watch. The NBA
 * page's own route comes first: it reads the injuries and the lineups when they are due and rebuilds the board on them (12 s
 * for the first visitor after a deploy), which the status route, building the NFL and NBA boards as stored, does not; the slate route builds the NHL slate and its picks. One at a time, the answers unread;
 * a build that still stands costs its route's reply alone.
 */
export const WARM_PATHS = ['/api/nba/picks', '/api/site/status', '/api/nhl/data/slate', '/api/nhl/data/picks', '/api/nhl/data/defense', '/api/nhl/data/firstgoal'];

export async function warm({ base, token, log = console }) {
  if (!token) return;
  for (const path of WARM_PATHS) {
    try {
      const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
      await res.body?.cancel();
      if (!res.ok) log.error(`[scheduler] warming ${path} failed: ${res.status}`);
    } catch (err) { log.error(`[scheduler] warming ${path} failed:`, err?.message || err); }
  }
}

/** Starts the clock once per process (instrumentation.js). */
export function startScheduler({ log = console } = {}) {
  if (globalThis.__ideaScheduler) return globalThis.__ideaScheduler;
  const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
  const token = process.env.NHL_ACTIONS_TOKEN || null;
  if (!token) log.error('[scheduler] NHL_ACTIONS_TOKEN is not set: the PropFinder pulls will be refused (the schedule refreshes still run)');
  // One warming at a time, and never beside a job (a pull needs the memory): a look that finds one under way leaves it to the next minute's.
  let busy = null;
  const alone = (work) => { if (busy) return; busy = work().catch((err) => log.error('[scheduler]', err)).finally(() => { busy = null; }); };
  const run = () => alone(async () => { if (await tick({ base, token, log })) await warm({ base, token, log }); });
  const early = setTimeout(() => alone(() => warm({ base, token, log })), FIRST_WARM_MS);
  const first = setTimeout(run, FIRST_TICK_MS);
  const every = setInterval(run, TICK_MS);
  early.unref?.(); first.unref?.(); every.unref?.();
  globalThis.__ideaScheduler = { startedAt: new Date().toISOString(), owner: OWNER, base, jobs: JOBS.map((j) => j.id) };
  log.log(`[scheduler] started (${OWNER}): ${JOBS.map((j) => `${j.id} ${j.at} ET`).join(', ')}`);
  return globalThis.__ideaScheduler;
}
