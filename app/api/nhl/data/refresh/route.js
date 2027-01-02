import { dailyRefresh, ingestGames, ingestLineups, restampPositions, stampFirstGoals, stampShifts } from '@/lib/nhl-data/ingest';
import { refreshShotpropz } from '@/lib/nhl-data/shotpropz';
import { rebuildGoalieRows } from '@/lib/nhl-data/goalies';
import { seasonYearOf } from '@/lib/nhl-data/picks-pure';
import { pullPropfinder, propfinderConfigured } from '@/lib/nhl-data/propfinder-api';
import { pullGaps } from '@/lib/nhl-data/price-gap';
import { dispatchLinesWorkflow } from '@/lib/nhl-data/github-dispatch';
import { authorize, todayET, DATE_RE } from '@/lib/nhl-data/util';
import { readJson, writeJson } from '@/lib/nhl-store';
import { buildScorecard } from '@/lib/nhl-data/scorecard';
import { scheduledSlotDone } from '@/lib/scheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PUBLIC_MIN_GAP_MS = 15 * 60 * 1000;
const lastPublic = new Map(); // throttle marker → ms of the last anonymous call let through (one entry per mode)
// The modes `only` may name. It also names the anonymous throttle's marker file, so anything else is refused
// before it reaches a store path.
const MODES = new Set(['games', 'lineups', 'eve', 'settle', 'restamp', 'shifts', 'firstgoals', 'propfinder', 'shotpropz', 'goalies', 'odds']);

// Called by the scheduled GitHub workflow (no secret: it only pulls public NHL
// data, so anonymous calls are allowed but throttled) and by the admin UI.
async function handle(request) {
  const url = new URL(request.url);
  const auth = await authorize(request, { allowToken: true });
  const date = url.searchParams.get('date') || todayET();
  const only = url.searchParams.get('only') || null; // games | lineups (&due=<minutes>: only games starting within that window) | settle (a played date: previews' last update + re-stamp) | restamp (stored games follow the snapshot) | shifts (stored games get their five-on-five time off the league's shift reports) | firstgoals (stored games get their first goal, shots by period and power-play shots) | propfinder | shotpropz (the team boards) | goalies (the season's goalie rows from the stored games, &season=) | odds (the price-gap tracker's light pull, signed in or with the token only) | (default) daily
  if (!DATE_RE.test(date)) return Response.json({ error: 'bad date' }, { status: 400 });
  if (only && !MODES.has(only)) return Response.json({ error: 'bad only' }, { status: 400 });
  // The price-gap tracker's look (lib/nhl-data/price-gap.js) spends PropFinder calls: never for an anonymous caller. It
  // answers 502 on a failed pull, so the scheduler's watch says so once.
  if (only === 'odds') {
    if (!auth.ok) return auth.response;
    try {
      const result = await pullGaps(date);
      return Response.json({ ok: result.ok, result }, { status: result.ok ? 200 : 502, headers: { 'Cache-Control': 'no-store' } });
    } catch (err) {
      console.error('[price-gap] pull failed:', err);
      return Response.json({ ok: false, error: err.message }, { status: 500 });
    }
  }
  // The GitHub workflow is the backstop for the server's own clock (lib/scheduler.js): a scheduled run names its
  // job and steps aside when the server already ran that slot (GitHub fires its schedules hours late).
  const job = url.searchParams.get('job');
  if (job) { const done = await scheduledSlotDone(job); if (done) return Response.json({ ok: true, skipped: done.running ? `the server's scheduler is running ${job} for ${done.date} since ${done.startedAt}` : `the server's scheduler ran ${job} for ${done.date} at ${done.finishedAt}` }, { headers: { 'Cache-Control': 'no-store' } }); }

  if (!auth.ok) {
    // One anonymous call per 15 minutes per mode, so the schedule can run the PropFinder
    // pull and the daily refresh back to back (each is its own request and memory peak).
    const marker = `data/meta/public-refresh${only ? `-${only}` : ''}.json`;
    // The slot is taken here, before the first await: a burst of calls all read the same stored marker (one shared
    // download) and every one of them passed. The stored marker below is what a restart remembers.
    const mem = lastPublic.get(marker) || 0;
    if (Date.now() - mem < PUBLIC_MIN_GAP_MS) return Response.json({ skipped: true, reason: 'throttled', lastRun: new Date(mem).toISOString() }, { status: 429 });
    lastPublic.set(marker, Date.now());
    try {
      const last = await readJson(marker);
      if (last?.at && Date.now() - Date.parse(last.at) < PUBLIC_MIN_GAP_MS) {
        lastPublic.set(marker, Date.parse(last.at));
        return Response.json({ skipped: true, reason: 'throttled', lastRun: last.at }, { status: 429 });
      }
      await writeJson(marker, { at: new Date().toISOString() });
    } catch (err) {
      // The store could not be read or written (it throws on an outage now): nothing ran, so the slot is given back.
      lastPublic.delete(marker);
      return Response.json({ ok: false, error: `the throttle could not be checked: ${err.message}` }, { status: 503 });
    }
  }

  try {
    let result;
    if (only === 'games') result = await ingestGames(date, { force: url.searchParams.get('force') === '1' });
    else if (only === 'lineups') {
      // The admin UI's "Refresh lines" also starts the GitHub run that fetches the GameDayTweets
      // pages this server is refused (and then reads every 15 minutes through each warm-up window). Never from the
      // runner's own token calls, and at most once a minute. Started first, so the pages are on their
      // way while NHL.com is read and the model runs (which can outlive the gateway's 100 s).
      let dispatch = null;
      if (auth.via === 'session' && url.searchParams.get('dispatch') === '1') {
        const marker = 'data/meta/gdt-dispatch.json';
        const last = await readJson(marker);
        if (last?.at && Date.now() - Date.parse(last.at) < 60 * 1000) dispatch = { ok: false, skipped: `already requested at ${last.at}` };
        else {
          dispatch = await dispatchLinesWorkflow({ date, due: null, chain: 180 });
          if (dispatch.ok) await writeJson(marker, { at: dispatch.at, date });
        }
      }
      // The admin UI asks for the read in the background (`background=1`): the reply comes at once and
      // the read, the re-stamp and the model run go on in this process (Render keeps it alive), so the
      // gateway's 100-second limit never cuts the reply. The panel watches the slate for the result.
      if (auth.via === 'session' && url.searchParams.get('background') === '1') {
        const startedAt = new Date().toISOString();
        ingestLineups(date, { dueWithinMin: null })
          .then((r) => console.log(`[nhl-data] background lineup read for ${date} done: ${r.withLineups}/${r.scheduled} lineups, ${r.gamedaytweets} GDT, model ${r.model?.ran ? 'ran' : r.model?.skipped || r.model?.error || 'n/a'}`))
          .catch((e) => console.error(`[nhl-data] background lineup read for ${date} failed:`, e));
        return Response.json({ ok: true, started: true, startedAt, result: { dispatch } }, { headers: { 'Cache-Control': 'no-store' } });
      }
      result = await ingestLineups(date, { dueWithinMin: Number(url.searchParams.get('due')) || null });
      if (dispatch) result.dispatch = dispatch;
    }
    // Tomorrow's lines off Daily Faceoff (the nhl-tomorrow watch); nothing for a date already on.
    else if (only === 'eve') result = date > todayET() ? await ingestLineups(date, { eve: true }) : { skipped: 'not a later date' };
    else if (only === 'settle') result = await ingestLineups(date, { settle: true });
    else if (only === 'restamp') result = await restampPositions(date);
    else if (only === 'shifts') result = await stampShifts(date);
    else if (only === 'firstgoals') result = await stampFirstGoals(date);
    else if (only === 'shotpropz') result = await refreshShotpropz();
    else if (only === 'goalies') result = await rebuildGoalieRows({ season: Number(url.searchParams.get('season')) || seasonYearOf(date) });
    else if (only === 'propfinder') result = propfinderConfigured() && date >= todayET() ? await pullPropfinder(date) : { ok: false, skipped: propfinderConfigured() ? 'past date' : 'PropFinder credentials are not configured' };
    else {
      result = await dailyRefresh(date);
      // The shuffle's "Read from" verdict, renewed once the day's games are in (lib/nhl-data/best-read.js):
      // the season's scorecard, read from every stored game and run, in the background — too long
      // for a request through the proxy — and stored for the shuffle to read with the slate.
      buildScorecard()
        .then((card) => console.log(`[nhl-data] best read renewed: ${card.players} player-games over ${card.slates} slates`))
        .catch((e) => console.error('[nhl-data] best read not renewed:', e));
    }
    return Response.json({ ok: true, result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[nhl-data] refresh failed:', err);
    return Response.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
