import { authorize, DATE_RE } from '@/lib/nhl-data/util';
import { resolveSlate, ensureSchedule, ensureInjuries, ensureLineups, lineupsLive, pullPropfinderSlate, publicRefreshAllowed, relearnCalibration, logExperiments, logClv, ensureNightPositions } from '@/lib/nba/store';
import { addDays } from '@/lib/nhl-data/util';
import { scheduledSlotDone } from '@/lib/scheduler';
import { pullJobs } from '@/lib/picks/pull-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PUBLIC_MIN_GAP_MS = 15 * 60 * 1000;
const jobs = pullJobs();

/** The date's PropFinder pull and the logs read off its board: { propfinder, experiments?, clv? }. */
async function pullNight(slate, { force }) {
  const out = { propfinder: await pullPropfinderSlate(slate, { force }) };
  // The experiments' pre-game log (lib/model-flags.js): the new pull's board, read before each game's tip. A failure is
  // reported here and never fails the pull.
  if (out.propfinder?.ok && !out.propfinder.skipped) {
    try { out.experiments = await logExperiments(slate); } catch (err) { console.warn('[nba] experiments log failed:', err.message); out.experiments = { error: err.message }; }
    // The closing-line log (lib/picks/clv.js): the pull's market reads and best bets, the last before each tip its close.
    try { out.clv = await logClv(slate); } catch (err) { console.warn('[nba] closing-line log failed:', err.message); out.clv = { error: err.message }; }
  }
  return out;
}

// ?date=YYYY-MM-DD&only=schedule (ESPN: the date's games, scores and the finished games' box scores)
// | propfinder (the date's players, lines and defenses) | lineups (RotoWire's starting lineups, admin) | (default) both. Called by the admin UI and the
// scheduled workflow; `only=propfinder&background=1` (the page's buttons) answers at once and `only=pull-status` says how
// that pull stands ({ job }, null when none is known: the server restarted); anonymous calls only refresh the public ESPN data, one per 15 minutes.
async function handle(request) {
  const url = new URL(request.url);
  const auth = await authorize(request, { allowToken: true });
  const only = url.searchParams.get('only');
  const date = url.searchParams.get('date');
  if (date && !DATE_RE.test(date)) return Response.json({ error: 'bad date' }, { status: 400 });
  // The GitHub workflow is the backstop for the server's own clock (lib/scheduler.js): a scheduled run names its
  // job and steps aside when the server already ran that slot (GitHub fires its schedules hours late).
  const job = url.searchParams.get('job');
  if (job) { const done = await scheduledSlotDone(job); if (done) return Response.json({ ok: true, skipped: done.running ? `the server's scheduler is running ${job} for ${done.date} since ${done.startedAt}` : `the server's scheduler ran ${job} for ${done.date} at ${done.finishedAt}` }, { headers: { 'Cache-Control': 'no-store' } }); }
  if (!auth.ok) {
    if (only === 'propfinder' || only === 'pull-status') return auth.response;
    const gate = await publicRefreshAllowed(PUBLIC_MIN_GAP_MS);
    if (!gate.ok) return Response.json({ skipped: true, reason: 'throttled', lastRun: gate.lastRun }, { status: 429 });
  }
  try {
    // `only=calibration` (token or admin): the season's scorecard graded again now and the board's calibration and
    // reliability learned from it, without waiting for new box scores (Vincent, 2026-10-31: "open the shuffle tab to
    // relearn the calibration"; the GitHub workflow's `what: calibration` runs it with the site's token).
    if (only === 'calibration') {
      if (!auth.ok) return auth.response;
      const cal = await relearnCalibration();
      const rel = cal?.reliability || null;
      return Response.json({ ok: true, calibration: cal ? { at: cal.at, from: cal.from, to: cal.to, nights: cal.nights, plays: cal.plays, rungs: cal.rungs, stored: !!cal.stored, plays_fits: Object.keys(cal.reads?.plays || {}).length, rung_fits: Object.keys(cal.reads?.rungs || {}).length } : null, reliability: rel ? Object.fromEntries(Object.entries(rel.markets || {}).map(([m, x]) => [m, { threshold: x.threshold, n: x.n, landed: x.landed, breakEven: x.breakEven, plays: x.plays }])) : null }, { headers: { 'Cache-Control': 'no-store' } });
    }
    // `only=positions` (token or admin): each night's positions stored (nba/<date>/positions.json, lib/nba/night-positions.js)
    // from `from` to `to` (or `date`); `force=1` builds a stored night again.
    if (only === 'positions') {
      if (!auth.ok) return auth.response;
      const from = url.searchParams.get('from') || date; const to = url.searchParams.get('to') || from;
      if (!from || !DATE_RE.test(from) || !DATE_RE.test(to) || from > to) return Response.json({ error: 'from and to (or date) are needed' }, { status: 400 });
      const nights = [];
      for (let d = from, i = 0; d <= to && i < 120; d = addDays(d, 1), i++) {
        try { nights.push(await ensureNightPositions(d, { force: url.searchParams.get('force') === '1' })); } catch (err) { nights.push({ date: d, stored: false, error: err.message }); }
      }
      return Response.json({ ok: true, nights }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const slate = await resolveSlate({ date });
    const out = { slate };
    if (only === 'pull-status') {
      if (!auth.ok) return auth.response;
      const j = jobs.get(slate.date);
      return Response.json({ ok: true, job: j && { startedAt: j.startedAt, finishedAt: j.finishedAt, running: j.running, error: j.error, result: j.result } }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (only === 'propfinder' && url.searchParams.get('background') === '1') {
      const force = url.searchParams.get('force') === '1';
      const j = jobs.start(slate.date, async () => ({ ok: true, slate, ...await pullNight(slate, { force }) }));
      return Response.json({ ok: true, started: true, startedAt: j.startedAt, slate }, { headers: { 'Cache-Control': 'no-store' } });
    }
    // `only=lineups` (admin): RotoWire's starting lineups read now, nothing else (Vincent, 2026-11-13: "a button to pull the
    // rotowire nba lineups", beside Pull PropFinder). RotoWire lists tonight alone, so another date, or a night whose games
    // have all started, reads nothing (`lineupsLive` in lib/nba/store.js).
    if (only === 'lineups') {
      if (!auth.ok) return auth.response;
      const { schedule } = await ensureSchedule(slate);
      const lu = await ensureLineups(slate, { force: true, schedule });
      const teams = lu.feed?.teams || {};
      out.lineups = { at: lu.feed?.fetchedAt || null, fetched: lu.fetched, changed: !!lu.changed, teams: Object.keys(teams).length, confirmed: Object.values(teams).filter((t) => t.status === 'confirmed').length, live: lineupsLive(slate, schedule) };
      return Response.json({ ok: true, ...out }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (only !== 'propfinder') {
      const { schedule, fetched, resultsStored } = await ensureSchedule(slate, { force: true });
      out.schedule = { games: schedule?.games?.length || 0, finals: (schedule?.games || []).filter((g) => g.final).length, fetched, resultsStored };
      // ESPN's league injury feed with the schedule: the second word on who plays tonight (lib/picks/injuries.js applyEspnInjuries).
      const inj = await ensureInjuries(slate, { force: true, schedule });
      out.injuries = inj.feed ? { at: inj.feed.at, fetched: inj.fetched, rows: inj.feed.rows.length } : { fetched: false };
      // RotoWire's starting lineups, tonight's night alone ("Lineup confirmed" beside a team on the Games tab).
      const lu = await ensureLineups(slate, { force: true, schedule });
      out.lineups = lu.feed?.teams ? { at: lu.feed.fetchedAt, fetched: lu.fetched, teams: Object.keys(lu.feed.teams).length, confirmed: Object.values(lu.feed.teams).filter((t) => t.status === 'confirmed').length } : { fetched: false };
      // New box scores: the season's scorecard graded again in the background, the board's calibration learned from it.
      if (resultsStored) relearnCalibration().catch((err) => console.warn('[nba] calibration relearn failed:', err.message));
      // The night over (every game final): where each player stood, stored once (the overnight and morning reads of last night).
      // A postponed game stays 'post' without being final; ensureNightPositions holds the night to its counted games.
      const counted = (schedule?.games || []).filter((g) => !g.preseason);
      if (counted.some((g) => g.final) && counted.every((g) => g.final || g.state === 'post')) {
        try { out.positions = await ensureNightPositions(slate.date, { force: resultsStored > 0 }); } catch (err) { console.warn('[nba] night positions failed:', err.message); out.positions = { error: err.message }; }
      }
    }
    if (auth.ok && only !== 'schedule') {
      Object.assign(out, await pullNight(slate, { force: url.searchParams.get('force') === '1' }));
    }
    return Response.json({ ok: true, ...out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[nba] refresh failed:', err);
    return Response.json({ error: 'refresh_failed', detail: err.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
