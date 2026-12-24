import { authorize, DATE_RE } from '@/lib/nhl-data/util';
import { readJson, writeJson } from '@/lib/nhl-store';
import { resolveWeek, ensureSchedule, ensureInjuries, pullPropfinderWeek, boardFor, logLeans, snapshotUpcomingAccuracy, refreshLivePrices } from '@/lib/nfl/store';
import { todayET, addDays } from '@/lib/nfl/week';
import { injuryChanges } from '@/lib/picks/injury-diff';
import { scheduledSlotDone } from '@/lib/scheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PUBLIC_MIN_GAP_MS = 15 * 60 * 1000;
const MODES = new Set(['schedule', 'propfinder', 'injuries', 'accuracy', 'odds']);
const bad = (what) => Response.json({ error: `bad ${what}` }, { status: 400 });

// ?only=schedule (ESPN: the week's games, scores and the finished games' box scores) | propfinder (the
// week's players, lines and defenses) | injuries (ESPN's injury feed read now, the board rebuilt on it and what moved
// reported: the board head's "Pull injuries", admin or token) | (default) both. Called by the admin UI and the scheduled
// workflow; anonymous calls only refresh the public ESPN data, one per 15 minutes, and only as the scheduled jobs call
// it (lib/schedule-jobs.js, .github/workflows/nfl-data.yml): a date of this week or the last, never a named week.
// Every parameter that names a week is checked before anything is written (the throttle marker included): the week
// becomes a store folder and ESPN's season type, and a forced read replaces what the folder holds.
async function handle(request) {
  const url = new URL(request.url);
  const auth = await authorize(request, { allowToken: true });
  const only = url.searchParams.get('only') || null;
  const q = (k) => url.searchParams.get(k) || null;
  const date = q('date');
  if (date && !DATE_RE.test(date)) return bad('date');
  if (only && !MODES.has(only)) return bad('only');
  if (!auth.ok) {
    if (only === 'propfinder' || only === 'injuries' || only === 'accuracy' || only === 'odds') return auth.response;
    if (q('season') || q('week') || q('type')) return bad('week');
    const today = todayET();
    if (date && (date < addDays(today, -7) || date > addDays(today, 1))) return bad('date');
  }
  let wk;
  try { wk = await resolveWeek({ date: date || undefined, season: q('season'), week: q('week'), type: q('type') }); }
  catch (err) { if (err?.status === 400) return bad(err.message.replace(/^bad /, '')); throw err; }
  // The GitHub workflow is the backstop for the server's own clock (lib/scheduler.js): a scheduled run names its
  // job and steps aside when the server already ran that slot (GitHub fires its schedules hours late).
  const job = url.searchParams.get('job');
  if (job) { const done = await scheduledSlotDone(job); if (done) return Response.json({ ok: true, skipped: done.running ? `the server's scheduler is running ${job} for ${done.date} since ${done.startedAt}` : `the server's scheduler ran ${job} for ${done.date} at ${done.finishedAt}` }, { headers: { 'Cache-Control': 'no-store' } }); }
  if (!auth.ok) {
    const marker = 'nfl/meta/public-refresh.json';
    const last = await readJson(marker);
    if (last?.at && Date.now() - Date.parse(last.at) < PUBLIC_MIN_GAP_MS) return Response.json({ skipped: true, reason: 'throttled', lastRun: last.at }, { status: 429 });
    await writeJson(marker, { at: new Date().toISOString() });
  }
  try {
    const out = { week: wk };
    if (only === 'accuracy') return Response.json({ ok: true, ...out, accuracy: await snapshotUpcomingAccuracy(wk) }, { headers: { 'Cache-Control': 'no-store' } });
    // The prices on the lists read again for the games due a look (lib/nfl/live-prices.js).
    if (only === 'odds') return Response.json({ ok: true, ...out, odds: await refreshLivePrices(wk) }, { headers: { 'Cache-Control': 'no-store' } });
    if (only === 'injuries') {
      // The board before and after the feed's read: the store reads the pull through the feed (pfFor), so the
      // projections follow at once; the diff says who changed status and which projections moved with them.
      // A played week is not read again (the store judges it on the stored schedule): its copy stands.
      const before = await boardFor(wk, { refresh: false });
      const inj = await ensureInjuries(wk, { force: true });
      const after = await boardFor(wk, { refresh: false });
      out.injuries = inj.feed ? { at: inj.feed.at || null, fetchedAt: inj.feed.fetchedAt || null, fetched: inj.fetched, rows: inj.feed.rows?.length || 0 } : { fetched: false };
      out.changes = injuryChanges(before, after);
      return Response.json({ ok: true, ...out }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (only !== 'propfinder') {
      const { schedule, fetched, resultsStored } = await ensureSchedule(wk, { force: true });
      out.schedule = { games: schedule?.games?.length || 0, finals: (schedule?.games || []).filter((g) => g.final).length, fetched, resultsStored };
      // ESPN's league injury feed with the schedule: the second word on who plays (lib/picks/injuries.js applyEspnInjuries).
      const inj = await ensureInjuries(wk, { force: true, schedule });
      out.injuries = inj.feed ? { at: inj.feed.at, fetched: inj.fetched, rows: inj.feed.rows.length } : { fetched: false };
    }
    if (auth.ok && only !== 'schedule') {
      out.propfinder = await pullPropfinderWeek(wk, { force: url.searchParams.get('force') === '1' });
      // The Tendencies lean on the new pull, logged before each kickoff (lib/nfl/store.js logLeans).
      try { out.leans = await logLeans(wk); } catch (err) { console.warn('[nfl] leans log failed:', err.message); out.leans = { error: err.message }; }
    }
    return Response.json({ ok: true, ...out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[nfl] refresh failed:', err);
    return Response.json({ error: 'refresh_failed', detail: err.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;

