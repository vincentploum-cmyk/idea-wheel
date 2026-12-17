// The model's own projections for a slate: the newest saved run whose slate
// date matches, indexed by team + player so the rink can show what the model
// said (λ shots, λ goals, 3+/4+ shot and 1+ goal probabilities). Runs are
// saved by the Model tab (NhlApp → /api/nhl/runs); this only reads them.
import { listRuns, listNames, getRun, isValidRunId, getRunResults, runsRevision } from '../nhl-store';
import { isOnFire } from '../../components/nhl/model-core';
import { modelKey } from './model-key';
import { addDays } from './util';

const MEMO_MS = 60 * 1000;
const memo = new Map(); // date → { at, rev, value }

export { modelKey };

/** Result rows → { key → compact projection }. */
export function indexModelRows(rows) {
  const out = {};
  for (const r of rows || []) {
    if (!r?.name) continue;
    out[modelKey(r.team, r.name)] = {
      sog: r.lambdaS ?? null, g: r.lambdaG ?? null, pts: r.lambdaP ?? null,
      // The run's goal λ with the opponent in it (`goalOpportunityLambda`: his goal rate × what the
      // opponent gives up at his position, his last five, his line and the pace), kept beside the
      // published λ goals, which is read off the points step (model-core.js, `lambdaGDisplay`).
      gOpp: r.goalOpportunityLambda ?? null,
      p2s: r.p2s ?? null, p3s: r.p3s ?? null, p4s: r.p4s ?? null, p5s: r.p5s ?? null, p1g: r.p1g ?? null, p2g: r.p2g ?? null,
      // The boards' rank inputs (the plays strip above each rink).
      attack: r.attackScore ?? null,
      gateOpen: r.gateOpen ?? null, line: r.todayLine ?? null, signal: r.signalScore ?? null, pos: r.pos || null,
      // The model's flame (1+ point ≥ 50%, 2.0+ iSCF/G, 16+ min), so the rink can show it.
      ...(r.pfPointsMode === 'on' ? { pfPointsVersion: r.pfPointsVersion } : {}),
      p1p: r.p1p ?? null, p2p: r.p2p ?? null, fire: isOnFire(r),
    };
  }
  return out;
}

/** Newest saved run with results for `date`, or null. */
export async function latestModelRun(date) {
  // Fresh for a minute, and dropped at once when a run is saved or deleted on this server.
  const hit = memo.get(date);
  if (hit && hit.rev === runsRevision() && Date.now() - hit.at < MEMO_MS) return hit.value;
  let value = null;
  try {
    let runs = (await listRuns(80)).filter((m) => m?.slateDate === date && m.hasResults);
    // A date older than the newest 80 runs (a week or so of autoruns): its runs by the id's UTC stamp, the day
    // before to the day after (runsFor in firstgoal-results.js). The newest 80 go first: a Model-tab run saved days
    // after its slate is outside that window.
    if (!runs.length && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const days = new Set([addDays(date, -1), date, addDays(date, 1)].map((d) => d.replace(/-/g, '')));
      const ids = (await listNames('runs')).filter((id) => isValidRunId(id) && days.has(id.slice(0, 8)));
      runs = (await Promise.all(ids.map((id) => getRun(id).catch(() => null)))).filter((m) => m?.slateDate === date && m.hasResults);
    }
    runs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const run = runs[0];
    if (run) {
      const rows = await getRunResults(run.id);
      const players = indexModelRows(Array.isArray(rows) ? rows : []);
      value = { id: run.id, createdAt: run.createdAt, label: run.label || null, source: run.source || null, players, count: Object.keys(players).length };
    }
  } catch (err) {
    console.error('[nhl-data] model run lookup failed:', err?.message || err);
  }
  memo.set(date, { at: Date.now(), rev: runsRevision(), value });
  return value;
}
