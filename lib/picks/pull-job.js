// A PropFinder pull started from the page runs on after the reply (the process stays up on Render): with a full night it
// can outlive the gateway's 100-second limit, which cut the reply of a pull that then finished and stored its lines.
// One job per slate, held in memory: a second press joins the pull under way, and a restart forgets it.
const KEEP = 8;

export function pullJobs() {
  const jobs = new Map();   // slate key → { startedAt, running, result, error, finishedAt }
  return {
    /** Start `run` for the slate, or join the one under way. */
    start(key, run) {
      const cur = jobs.get(key);
      if (cur?.running) return cur;
      const job = { startedAt: new Date().toISOString(), running: true, result: null, error: null, finishedAt: null };
      jobs.delete(key);
      jobs.set(key, job);
      for (const [k, j] of jobs) { if (jobs.size <= KEEP) break; if (!j.running) jobs.delete(k); }
      job.done = Promise.resolve().then(run)
        .then((result) => { job.result = result; }, (err) => { job.error = err?.message || String(err); console.error(`[picks] background pull for ${key} failed:`, err); })
        .finally(() => { job.running = false; job.finishedAt = new Date().toISOString(); });
      return job;
    },
    get: (key) => jobs.get(key) || null,
  };
}
