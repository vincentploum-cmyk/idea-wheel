// Runs the model on the server for a slate date, with exactly the inputs the
// Model tab would use, and saves the run like the browser does:
//   season + L5 matchups  → the PropFinder workbooks stored for the date
//   lineups               → the position snapshot (NHL.com + beat writers, newest wins)
//   historical profiles   → stored skater games (last 365 days)
//   home/away stats       → stored skater games (last 82)
//   pace                  → MoneyPuck team pace (the stored teams snapshot)
// It is called after every lineup capture and every matchup-file import, and
// skips when nothing changed since the last automatic run (autoKey) or when a
// required input is missing. The model's math is the same code the browser runs.
import * as XLSX from 'xlsx';
import { createHash } from 'node:crypto';
import { readJson, writeJson, createRun, listRuns } from '../nhl-store';
import { readSlateFile, slateMetaPath } from './matchups';
import { positionsPath } from './positions';
import { todayET } from './util';
import { loadMoneyPuck } from './moneypuck';
import { buildLineups, buildHistorical, buildPlayerStats, buildPace, toBuffer, BUILDERS_VERSION } from './build';
import { parseMatchups, parsePlayerHomeAway, parseLineups, parsePaceWorkbook, parseHistoricalProfiles, buildProjections, summarizeRun } from '../../components/nhl/model-core';
import { applyP1pCalibration } from './points-calibration';
import { applyRestPointsCut } from './rest-points';
import { teamsPlayedNightBefore } from './rest';
import { pointsMode, POINTS_VERSION } from './skater-points';
import { rotowirePath } from './rotowire';
import { teamAbbrFromText } from './teams';
import { onPowerPlayUnit } from './picks-pure';
import { modelFlags } from '../model-flags';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const AUTO_USER = { email: 'automation@ideareels.io' };

/** Teams on the slate whose lines came from a lineup source (not the bare roster). */
export function coveredTeams(snapshot) {
  const out = [];
  for (const g of Object.values(snapshot?.games || {})) {
    for (const abbr of [g.away, g.home]) {
      const t = g.teams?.[abbr];
      if (t && t.source !== 'roster') out.push({ abbr, source: t.source, players: Object.values(t.players || {}).filter((p) => p.inLineup !== false && p.line).map((p) => `${p.name}|${p.pos}|${p.line}`).sort() });
    }
  }
  return out;
}

/**
 * Fingerprint of everything the run depends on; equal keys mean "nothing to re-run". `extra` =
 * other inputs' versions (MoneyPuck's updatedAt). The builders' version is part of it, so a fix
 * to a built workbook re-runs the model on the next read.
 */
export function autoRunKey(date, meta, covered, extra = null) {
  const h = createHash('sha1');
  h.update(JSON.stringify([BUILDERS_VERSION, POINTS_VERSION, pointsMode(), modelFlags().nhlP1pCalibration, date, meta?.files?.season?.receivedAt || null, meta?.files?.l5?.receivedAt || null, covered.map((t) => [t.abbr, t.players]), extra]));
  return `auto:${h.digest('hex').slice(0, 32)}`;
}

const file = (buf, name) => new File([buf], name, { type: XLSX_TYPE });
export const attemptPath = (date) => `data/meta/autorun/${date}.json`;
const ATTEMPT_TTL_MS = 24 * 3600 * 1000;
const BUILD = (process.env.RENDER_GIT_COMMIT || '').slice(0, 12) || null; // the deploy an attempt ran on

/**
 * An earlier attempt for the same inputs that never finished (the process died
 * mid-run, e.g. out of memory) blocks a retry for a day: the hourly lineup reads
 * must not take the site down every hour. `force` overrides.
 */
export function attemptBlocks(prev, autoKey, now = Date.now(), build = BUILD) {
  if (!prev || prev.autoKey !== autoKey || prev.finishedAt) return false;
  // A new deploy may carry the fix for what killed the run: it gets one fresh attempt.
  if (build && prev.build && prev.build !== build) return false;
  const started = Date.parse(prev.startedAt || '');
  return Number.isFinite(started) && now - started < ATTEMPT_TTL_MS;
}

/**
 * The newest automatic run saved for `date` (`runs` newest first, as listRuns answers). Only this one says whether
 * the inputs changed: lines that go A, B, A again match an older run's key while the newest run still holds B.
 */
// The server's own runs only (autoRunKey's "auto:<hash>"): the Model tab saves its runs with an autoKey of another shape,
// which never matches, so taking it for the last automatic run re-ran the model on unchanged inputs after every visit.
export const lastAutoRun = (runs, date) => (runs || []).find((r) => r.slateDate === date && typeof r.autoKey === 'string' && r.autoKey.startsWith('auto:')) || null;

/**
 * Run and save the model for `date` when its inputs are in place and changed.
 * Returns { ran, runId?, players?, games?, skipped? }.
 */
export async function autoRunModel(date, { force = false } = {}) {
  // A past date's games are over: a run saved now would never stand for any of them (the scorecard
  // grades the newest run saved before puck drop) and would only replace the pre-game run the rink shows.
  if (!force && date < todayET()) return { ran: false, skipped: 'the date is past: its games are over, no run is saved after them' };
  const [meta, snap, mp] = await Promise.all([readJson(slateMetaPath(date)), readJson(positionsPath(date)), loadMoneyPuck().catch(() => ({ teams: null }))]);
  if (!meta?.files?.season || !meta?.files?.l5) return { ran: false, skipped: 'no PropFinder matchup files (season + L5) stored for this date' };
  const covered = coveredTeams(snap);
  if (!covered.length) return { ran: false, skipped: 'no lineups captured yet' };
  // MoneyPuck's snapshot is a pace input: a fresh one re-runs the model like changed lines do.
  const powerPlay = await readJson(rotowirePath(date)).catch(() => null);
  const units = Object.fromEntries(Object.entries(powerPlay?.teams || {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([team, data]) => [team, (data.pp1 || []).map((p) => p.name).filter(Boolean).sort()]));
  const autoKey = autoRunKey(date, meta, covered, { pace: mp.teams?.updatedAt || null, units });
  if (!force) {
    const same = lastAutoRun(await listRuns(80), date);
    if (same?.autoKey === autoKey) return { ran: false, skipped: 'inputs unchanged since the last automatic run', runId: same.id };
    const prev = await readJson(attemptPath(date));
    if (attemptBlocks(prev, autoKey)) return { ran: false, skipped: `an earlier attempt with these inputs did not finish (${prev.startedAt}); not retried for a day`, attempt: prev };
  }
  const attempt = { date, autoKey, startedAt: new Date().toISOString(), build: BUILD, stages: [] };
  await writeJson(attemptPath(date), attempt);
  const finish = async (extra) => { await writeJson(attemptPath(date), { ...attempt, finishedAt: new Date().toISOString(), ...extra }).catch(() => {}); };
  // Each stage is written as it completes, with the process memory, so a run the
  // process did not survive still says how far it got (shown on the Model tab).
  const stage = async (name) => {
    const m = process.memoryUsage();
    attempt.stages.push({ name, at: new Date().toISOString(), rssMb: Math.round(m.rss / 1e6), heapMb: Math.round(m.heapUsed / 1e6) });
    await writeJson(attemptPath(date), attempt).catch(() => {});
  };

  try {
    // Inputs are built one at a time and turned into their file bytes as soon as they
    // are parsed, so only one workbook object is alive at a time (the history workbook
    // alone is a full season of skater games; the server has 512 MB).
    const [seasonBlob, l5Blob] = await Promise.all([readSlateFile(date, 'season'), readSlateFile(date, 'l5')]);
    if (!seasonBlob || !l5Blob) { await finish({ skipped: 'matchup workbook missing' }); return { ran: false, skipped: 'matchup workbook missing from storage' }; }
    const seasonBuf = Buffer.from(await seasonBlob.arrayBuffer());
    const l5Buf = Buffer.from(await l5Blob.arrayBuffer());
    await stage('matchup files read');
    const lu = await buildLineups(date);
    if (!lu) { await finish({ skipped: 'no lineup rows' }); return { ran: false, skipped: 'no lineup rows to build' }; }

    // The same pipeline as NhlModel.run(), minus the browser's FileReader.
    const games = parseMatchups(XLSX.read(seasonBuf, { type: 'buffer' }), XLSX.read(l5Buf, { type: 'buffer' }));
    if (!games.length) { await finish({ skipped: 'no games parsed' }); return { ran: false, skipped: 'no games parsed from the matchup workbooks' }; }
    await stage('matchups parsed');
    const lineupsBuf = toBuffer(lu.wb);
    const lineupData = parseLineups(lineupsBuf.toString('binary'));

    await stage('lineups built');
    // Pace from MoneyPuck, in the pace workbook's layout, parsed like an upload would be.
    const pace = await buildPace(date).catch((err) => { console.warn('[autorun] pace build failed:', err?.message || err); return null; });
    const paceBuf = pace ? toBuffer(pace.wb) : null;
    let paceData = null;
    if (paceBuf) {
      try { paceData = parsePaceWorkbook(paceBuf.toString('binary'), games); } catch (err) { console.warn('[autorun] pace parse failed:', err?.message || err); }
    }
    await stage('pace built');
    let ps = await buildPlayerStats(date).catch(() => null);
    const playerStatsBuf = ps ? toBuffer(ps.wb) : null;
    const playerHomeAway = playerStatsBuf ? parsePlayerHomeAway(playerStatsBuf.toString('binary')) : null;
    const playerStatsName = ps?.name;
    ps = null;

    await stage('home/away stats built and parsed');
    let hist = await buildHistorical(date).catch(() => null);
    await stage('history workbook built');
    const histBuf = hist ? toBuffer(hist.wb) : null;
    await stage('history workbook written');
    const histName = hist?.name;
    let histProfiles = null;
    if (hist) {
      try { histProfiles = parseHistoricalProfiles(hist.wb, playerHomeAway); } catch (err) { console.warn('[autorun] history parse failed:', err?.message || err); }
    }
    hist = null;
    await stage('history parsed');

    const projected = buildProjections(games, histProfiles, playerHomeAway, lineupData, paceData);
    // The 1+ point calibration experiment, after the model and before the run is saved (points-calibration.js).
    applyP1pCalibration(projected, modelFlags().nhlP1pCalibration);
    // The second night of a back-to-back: the 1+ point cut for the teams that played last night, last (rest-points.js).
    const rest = await teamsPlayedNightBefore(date).catch((err) => { console.warn('[autorun] last night\'s teams not read:', err?.message || err); return null; });
    if (rest) applyRestPointsCut(projected, rest.teams);

    // Save the unit as known at run time. Never join an updated postgame unit into a replay.
    const teammates = new Map();
    for (const r of projected) {
      if (!teammates.has(r.team)) teammates.set(r.team, []);
      teammates.get(r.team).push(r.name);
    }
    for (const r of projected) {
      const names = units[teamAbbrFromText(r.team) || r.team];
      r.pregamePP1 = names?.length ? onPowerPlayUnit(names, r.name, teammates.get(r.team)) : null;
    }
    await stage('projections built');
    const names = { season: { name: meta.files.season.name }, l5: { name: meta.files.l5.name } };
    const summary = {
      ...summarizeRun(names, projected, games),
      slateDate: date, source: 'auto', autoKey,
    };
    summary.label = `Auto · ${summary.label || date}`.slice(0, 120);
    const files = {
      season: file(seasonBuf, meta.files.season.name), l5: file(l5Buf, meta.files.l5.name),
      lineups: file(lineupsBuf, lu.name),
      ...(histBuf ? { hist: file(histBuf, histName) } : {}),
      ...(playerStatsBuf ? { playerStats: file(playerStatsBuf, playerStatsName) } : {}),
      ...(paceBuf ? { pace: file(paceBuf, pace.name) } : {}),
    };
    const run = await createRun({ files, summary, results: projected, user: AUTO_USER });
    await finish({ runId: run.id, players: projected.length, peakRssMb: Math.max(...attempt.stages.map((x) => x.rssMb), Math.round(process.memoryUsage().rss / 1e6)) });
    return { ran: true, runId: run.id, players: projected.length, games: games.length, teamsWithLines: covered.length, pace: pace ? { teams: pace.teams, updatedAt: pace.updatedAt } : null };
  } catch (err) {
    await finish({ error: String(err?.message || err) });
    throw err;
  } finally {
    // The run's workbooks and buffers are garbage now; collect them before the next
    // request rather than letting them sit (the instance has little headroom).
    if (typeof globalThis.gc === 'function') globalThis.gc();
  }
}
