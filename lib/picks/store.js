// Storage for a sport's board, in the same private bucket as the NHL model:
//   <sport>/<slate>/schedule.json           the slate's games and scores (ESPN)
//   <sport>/<slate>/sheets/<id>.json        a parsed cheat sheet (rows + meta)
//   <sport>/<slate>/sheets/<id>.pdf         an image PDF kept for OCR (and a re-read)
//   <sport>/<slate>/sheets/<id>.ocr.json    the OCR words per page (a re-parse needs no new read)
//   <sport>/<slate>/sheets-index.json       the slate's sheets
//   <sport>/<slate>/propfinder.json         the slate's PropFinder pull (players, lines, defenses)
//   <sport>/<slate>/results/<gameId>.json   a finished game's box score (ESPN)
//   <sport>/meta/*.json                     last refresh / pull outcomes
//   <sport>/meta/calibration.json           the board's chances calibrated (lib/picks/calibration.js), when the sport asks for it
// A slate is an NFL week ({ season, week, type }) or an NBA date ({ date }); the sport's config
// says how it keys, resolves and fetches.
import { carryForward } from './line-history';
import { recipeOf } from './projection';
import crypto from 'crypto';
import { readJson, writeJson, writeBlob, readBlob } from '../nhl-store';
import { inputsMemo } from '../memo';
import { normName } from '../nhl-data/names';
import { pdfTables } from './pdf';
import { pdfImages, ocrPdf } from './ocr';
import { outGroup, outTiles, teamSeason } from './out-boosts';
import { absentByTeam, withoutOf, healthOf, shortNames, withoutWeight, applyOverrides, applyBoxScores, applyEspnInjuries, applyLineupOuts, teammateSplits, statusOf, injuryCounts } from './injuries';
import { asOf, gradeBoard, gradePredictors, summarize, etDate, cutToDay } from './scorecard';
import { calibrationOf, sameCalibration } from './calibration';
import { reliabilityOf } from './reliability';

const SCORE_MEMO_MS = 10 * 60 * 1000;      // a graded slate is kept this long

const PREVIEW_ROWS = 40;
const OCR_MAX_PAGES = 40;
const OCR_STALE_MS = 10 * 60 * 1000;   // a page takes seconds: ten minutes without one and the job is gone

// One read-modify-write of a sheets index at a time (the queue lib/nhl-data/ingest.js keeps per file, `exclusive`). On
// globalThis: the routes' module instances of one server share it.
const indexTails = (globalThis.__picksSheetIndexTails ||= new Map());
function withIndex(path, fn) {
  const run = (indexTails.get(path) || Promise.resolve()).then(fn);
  const tail = run.then(() => {}, () => {});
  indexTails.set(path, tail);
  tail.then(() => { if (indexTails.get(path) === tail) indexTails.delete(path); });
  return run;
}
const ocrJobs = new Map();   // running OCR jobs by sheet path, one at a time per sheet

const SCHEDULE_FRESH_MS = 6 * 3600 * 1000;      // a quiet slate's schedule
const SCHEDULE_LIVE_MS = 10 * 60 * 1000;        // while a game is on or just finished
const INJURIES_FRESH_MS = 20 * 60 * 1000;      // the league injury feed (ESPN) while the slate is live
const LINEUPS_FRESH_MS = 5 * 60 * 1000;        // the starting lineups (RotoWire, the NBA) while the night's games are to start

/**
 * { sport ('nfl' | 'nba'), slateKey(slate) → path segment, seasonOf(slate) → the logs' season,
 *   resolveSlate(params) → slate (async), slateFromFileName(name, resolveSlate) → slate (async),
 *   fetchSchedule(slate) → { games, extra }, fetchSummary(gameId), parseCheatSheet, countByGroup,
 *   parseOcrPages(pages, { roster, schedule }) → { rows, games, warnings, preview } for an image PDF (optional),
 *   nearSlates(slate) → the slates whose PropFinder pull may stand in as the roster (optional),
 *   pullSlate, buildBoard, propfinderConfigured, slateLabel(slate), sameSlate(a, b),
 *   shuffleOf (lib/picks/shuffle.js, optional), actualFor, statOf, marketKeys (the scorecard's market order),
 *   withoutSeason (true: the card's w/o split and teammate table count this season's games for this team alone),
 *   calibrate (true: the board prints its chances through the calibration the season's scorecard learns) }
 */
/**
 * The books' snapshot a night is graded against: the latest taken before the first tip, else the first of the day.
 * Then per finished player-market with both a projection (`ranges[market].exp`) and a consensus line: { key, team, market,
 * proj, line, books, fairOver, actual }.
 */
export function vsBookRows(board, bookLines, actualOf) {
  const snaps = bookLines?.snapshots || [];
  const snap = [...snaps].reverse().find((x) => x.beforeTip) || snaps[0];
  if (!snap) return [];
  const byKey = new Map((snap.players || []).map((p) => [`${p.team}|${p.key}`, p]));
  const out = [];
  for (const g of board?.games || []) {
    if (!g.final) continue;
    for (const side of Object.values(g.sides || {})) for (const p of side.players || []) {
      const bp = byKey.get(`${side.team}|${p.key}`); if (!bp) continue;
      for (const [market, m] of Object.entries(bp.markets || {})) {
        const c = m.consensus; const proj = p.ranges?.[market]?.exp;
        if (!c || proj == null) continue;
        const actual = actualOf(g, p, market);
        if (actual == null) continue;
        out.push({ game: g.id, key: p.key, team: side.team, market, proj, line: c.line, books: c.books, fairOver: c.fairOver ?? null, actual, at: snap.at });
      }
    }
  }
  return out;
}

/**
 * The board against the books, per market: how far each was from what he got (MAE), which way each leaned (bias: got − said),
 * the two halved, and when the board's figure sat a point or more off the line, how often he landed on the board's side.
 */
export function vsBookOf(rows) {
  const out = {};
  const by = new Map();
  for (const r of rows) { const l = by.get(r.market) || []; l.push(r); by.set(r.market, l); }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  for (const [market, l] of by) {
    const n = l.length; const mean = (f) => l.reduce((t, r) => t + f(r), 0) / n;
    const leans = l.filter((r) => Math.abs(r.proj - r.line) >= 1 && r.actual !== r.line);
    const right = leans.filter((r) => (r.proj > r.line) === (r.actual > r.line)).length;
    out[market] = {
      n, board: r3(mean((r) => Math.abs(r.actual - r.proj))), book: r3(mean((r) => Math.abs(r.actual - r.line))), half: r3(mean((r) => Math.abs(r.actual - (r.proj + r.line) / 2))),
      boardBias: r3(mean((r) => r.actual - r.proj)), bookBias: r3(mean((r) => r.actual - r.line)),
      leans: leans.length, leanRight: leans.length ? r3(right / leans.length) : null,
    };
  }
  return out;
}

/** Book-line snapshots kept a slate: the day's first and the latest few (lib/picks/store.js `bookLines`). */
export const BOOK_SNAPSHOTS = 6;

export function makeStore(cfg) {
  const { sport, slateKey } = cfg;
  const scoreMemo = new Map();   // slate key → { at, value }: a finished slate's grading
  // The board and the shuffle are pure over the slate's stored files (the same objects between
  // requests until one is written): the picks, the shuffle, the status and the start screen
  // read the same board instead of each building it.
  const boardMemo = inputsMemo({ max: 4 });
  const shuffleMemo = inputsMemo({ max: 8 });
  const pfMemo = inputsMemo({ max: 4 });

  /**
   * The slate's pull read through the league injury feed (ESPN's, stored per slate by `ensureInjuries`; lib/picks/injuries.js
   * applyEspnInjuries) and then the admin's injury overrides (applyOverrides: the hand beats the feed), the same object
   * while the three files are. The stored box scores come on top in buildBoard (applyBoxScores).
   */
  async function pfFor(slate) {
    const [pfRaw, espn, overrides] = await Promise.all([readJson(P.propfinder(slate)), cfg.fetchInjuries ? readJson(P.espnInjuries(slate)) : null, readJson(P.overrides(slate))]);   // a write through setOverride drops the cached copy
    if (!pfRaw) return null;
    const pf = await withPages(slate, pfRaw);
    const o = overrides?.players || null;
    const withO = o && Object.keys(o).length;
    if (!espn?.rows && !withO) return pf;
    return pfMemo.get([pf, espn || pf, overrides || pf], () => {
      const a = espn?.rows ? applyEspnInjuries(pf, espn) : pf;
      const b = withO ? applyOverrides(a, o) : a;
      // The feed's depth chart rides along (the NFL's quarterback order, lib/nfl/espn.js fetchInjuries): the board lists the starter alone.
      return espn?.depth ? { ...b, espnDepth: espn.depth, espnDepthAt: espn.depthAt || null } : b;
    });
  }

  /**
   * The pull with its pages' digest attached as `matchups` (cfg.digestPages; the NFL's matchup pages feed the numbers): the
   * digest stored beside the pull (written by the pull; a pull stored before the digest existed gets it here, once, from its
   * page files). The same pull object always gets the same result back, so the board's memo still holds.
   */
  const pagesMemo = new WeakMap();
  async function withPages(slate, pf) {
    if (!cfg.digestPages || !pf?.pages || !Object.keys(pf.pages).length) return pf;
    if (pagesMemo.has(pf)) return pagesMemo.get(pf);
    let digest = await readJson(P.propfinderPagesDigest(slate)).catch(() => null);
    // A digest of another shape (cfg.digestVersion) is built again from the pages, once.
    if (!digest || digest.at !== pf.at || (cfg.digestVersion != null && digest.v !== cfg.digestVersion)) {
      try {
        const pages = {};
        for (const name of Object.keys(pf.pages)) { const x = await readJson(P.propfinderPage(slate, name), { fresh: true }).catch(() => null); if (x?.data) pages[name] = x.data; }
        digest = cfg.digestPages(pages, { at: pf.at });
        if (digest) await writeJson(P.propfinderPagesDigest(slate), digest, { gzip: true }).catch(() => {});
      } catch (err) { console.error(`[${sport}] pages digest failed:`, err?.message || err); digest = null; }
    }
    const out = digest ? { ...pf, matchups: digest } : pf;
    pagesMemo.set(pf, out);
    return out;
  }

  /**
   * The league injury feed for the slate (cfg.fetchInjuries, ESPN's for the NBA), stored at `espnInjuries` and read
   * again when older than INJURIES_FRESH_MS while the slate is live (cfg.injuriesLive(slate, schedule): today or
   * later, a game still to play); a past slate keeps the copy it has (or none), even when forced, and a failed read keeps
   * the stored one. Never throws.
   */
  async function ensureInjuries(slate, { force = false, schedule = null } = {}) {
    if (!cfg.fetchInjuries) return { feed: null, fetched: false };
    const path = P.espnInjuries(slate);
    const feed = await readJson(path);
    // The feed is today's: a slate that is not live is never read, forced or not, with a stored copy or without. A caller
    // with no schedule in hand ("Pull injuries") is judged on the stored one.
    const sched = schedule ?? (cfg.injuriesLive ? await readJson(P.schedule(slate)) : null);
    const live = cfg.injuriesLive ? cfg.injuriesLive(slate, sched) : true;
    const stale = !feed?.fetchedAt || Date.now() - Date.parse(feed.fetchedAt) > INJURIES_FRESH_MS;
    if (!live || (!force && !stale)) return { feed, fetched: false };
    try {
      const got = await cfg.fetchInjuries(slate);
      if (got?.rows) { await writeJson(path, got); return { feed: got, fetched: true }; }
    } catch (err) { console.error(`[${sport}] injury feed failed:`, err?.message || err); }
    return { feed, fetched: false };
  }

  /**
   * The night's starting lineups (cfg.fetchLineups, RotoWire's for the NBA: each team's five and "expected" / "confirmed"),
   * stored at `lineups` and read again when older than LINEUPS_FRESH_MS while cfg.lineupsLive(slate, schedule) (the night is
   * today and a game is still to start). The page is today's alone: a read dated for another night is not stored. A past
   * slate keeps its copy; a failed read keeps the stored one. Never throws.
   */
  async function ensureLineups(slate, { force = false, schedule = null } = {}) {
    if (!cfg.fetchLineups) return { feed: null, fetched: false };
    const path = P.lineups(slate);
    const feed = await readJson(path);
    const live = cfg.lineupsLive ? cfg.lineupsLive(slate, schedule) : true;
    const seen = Math.max(Date.parse(feed?.fetchedAt || '') || 0, lineupsChecked.get(path) || 0);
    const stale = !seen || Date.now() - seen > LINEUPS_FRESH_MS;
    if (!live || (!force && !stale)) return { feed, fetched: false };
    try {
      const got = await cfg.fetchLineups(slate);
      if (got?.teams && (!got.date || got.date === slateKey(slate))) {
        // The watch reads the page every few minutes (lib/scheduler.js): a read that says what the stored one says is
        // remembered, not written (a write bumps the store's revision and the board is kept per stored feed).
        if (feed?.teams && lineupsKey(feed) === lineupsKey(got)) { lineupsChecked.set(path, Date.now()); return { feed, fetched: true, changed: false }; }
        // When each team's five was first read confirmed, carried from read to read.
        const now = got.fetchedAt || new Date().toISOString();
        const teams = Object.fromEntries(Object.entries(got.teams).map(([t, x]) => [t, x.status === 'confirmed' ? { ...x, confirmedAt: (feed?.teams?.[t]?.status === 'confirmed' && feed.teams[t].confirmedAt) || now } : x]));
        const next = { ...got, teams };
        await writeJson(path, next);
        lineupsChecked.delete(path);
        return { feed: next, fetched: true, changed: true };
      }
    } catch (err) { console.error(`[${sport}] lineups read failed:`, err?.message || err); }
    return { feed, fetched: false };
  }
  /** What a lineups read says, apart from when it was read: each team's status, five and doubts. */
  const lineupsKey = (feed) => JSON.stringify(Object.keys(feed?.teams || {}).sort().map((t) => [t, feed.teams[t].status || null, feed.teams[t].starters || [], feed.teams[t].mayNotPlay || []]));
  /** When the page was last read and said the same as the stored feed (this process), path → ms. */
  const lineupsChecked = new Map();
  /** The lineups as the board carries them: { at, source, url, teams: { ABBR: { status, starters, mayNotPlay, confirmedAt? } } }, null without a read; `at` is the last read (the slate's last check when given), stored or the same again. */
  const lineupsOf = (feed, slate = null) => {
    if (!feed?.teams) return null;
    const checked = slate ? lineupsChecked.get(P.lineups(slate)) : null;
    const at = checked && checked > (Date.parse(feed.fetchedAt || '') || 0) ? new Date(checked).toISOString() : feed.fetchedAt || feed.at || null;
    return { at, source: feed.source || null, url: feed.url || null, teams: Object.fromEntries(Object.entries(feed.teams).map(([t, x]) => [t, { status: x.status || null, starters: x.starters || [], mayNotPlay: x.mayNotPlay || [], ...(x.confirmedAt ? { confirmedAt: x.confirmedAt } : {}) }])) };
  };

  /** The slate's injury overrides as stored: { players: { "<TEAM>|<key>": { status, detail, name, at } } }. */
  async function loadOverrides(slate) { return (await readJson(P.overrides(slate))) || { players: {} }; }

  /**
   * The admin's word over the report for one player on the slate: status 'Active' (he plays) or
   * 'Out', with a detail; null clears it. The board, the shuffle and the card read the pull
   * through it at once (`pfFor`).
   */
  async function setOverride(slate, { team, key, status, detail = null, name = null }) {
    if (!team || !key) throw new Error('team and key are required');
    const cur = await loadOverrides(slate);
    const players = { ...(cur.players || {}) };
    const k = `${team}|${key}`;
    if (!status) delete players[k];
    else players[k] = { status: statusOf(status), detail: detail || null, name: name || null, at: new Date().toISOString() };
    const next = { ...cur, players, updatedAt: new Date().toISOString() };
    await writeJson(P.overrides(slate), next);
    return next;
  }
  const P = {
    schedule: (s) => `${sport}/${slateKey(s)}/schedule.json`,
    index: (s) => `${sport}/${slateKey(s)}/sheets-index.json`,
    sheet: (s, id) => `${sport}/${slateKey(s)}/sheets/${id}.json`,
    sheetPdf: (s, id) => `${sport}/${slateKey(s)}/sheets/${id}.pdf`,
    sheetOcr: (s, id) => `${sport}/${slateKey(s)}/sheets/${id}.ocr.json`,
    propfinder: (s) => `${sport}/${slateKey(s)}/propfinder.json`,
    // Everything else the pull carried (`extra`, the NFL's `keepExtra`): beside the board's file, never read by the board,
    // one file a team and an index of the players kept.
    propfinderExtra: (s, abbr) => `${sport}/${slateKey(s)}/propfinder-extra/${abbr}.json`,
    propfinderExtraIndex: (s) => `${sport}/${slateKey(s)}/propfinder-extra/index.json`,
    // PropFinder's cheat-sheet pages the pull keeps (the NFL's role matchups …), one file a page.
    propfinderPage: (s, name) => `${sport}/${slateKey(s)}/propfinder-pages/${name}.json`,
    // The pages digested for the board (cfg.digestPages: the NFL's lib/nfl/matchups.js), so a build reads one small file.
    propfinderPagesDigest: (s) => `${sport}/${slateKey(s)}/propfinder-pages-digest.json`,
    // PropFinder's Defensive Matchups route (the NBA), as it answered: beside the board's file, not read by the board.
    propfinderDefensiveMatchups: (s) => `${sport}/${slateKey(s)}/propfinder-defensive-matchups.json`,
    overrides: (s) => `${sport}/${slateKey(s)}/injury-overrides.json`,
    espnInjuries: (s) => `${sport}/${slateKey(s)}/injuries-espn.json`,
    lineups: (s) => `${sport}/${slateKey(s)}/lineups.json`,
    // Every book's lines for the main markets, one snapshot a pull (the first of the day and the latest kept): `bookLines`.
    bookLines: (s) => `${sport}/${slateKey(s)}/book-lines.json`,
    result: (s, gameId) => `${sport}/${slateKey(s)}/results/${gameId}.json`,
    refreshMeta: `${sport}/meta/refresh.json`,
    pfMeta: `${sport}/meta/propfinder-pull.json`,
    publicMarker: `${sport}/meta/public-refresh.json`,
    calibration: `${sport}/meta/calibration.json`,
  };

  /** The calibration the board prints through (the season's scorecard learns it), or null: the chances as stated. */
  async function loadCalibration() {
    if (!cfg.calibrate) return null;
    const cal = await readJson(P.calibration).catch(() => null);
    return cal?.reads ? cal : null;
  }

  /** The slate's schedule, fetched when missing, stale, or live; finished games' box scores stored alongside. */
  async function ensureSchedule(slate, { force = false, results = true } = {}) {
    const path = P.schedule(slate);
    let sched = await readJson(path);
    const now = Date.now();
    const live = sched?.games?.some((g) => g.state === 'in' || (!g.final && Date.parse(g.date) < now && now - Date.parse(g.date) < 5 * 3600 * 1000));
    const stale = !sched?.fetchedAt || now - Date.parse(sched.fetchedAt) > (live ? SCHEDULE_LIVE_MS : SCHEDULE_FRESH_MS);
    let fetched = false;
    if (force || stale) {
      try {
        const got = await cfg.fetchSchedule(slate);
        if (got) {
          // ESPN's scoreboard carries no `odds` on a finished event: the line last stored stays (the boards and the scorecard
          // of a finished night are rebuilt from the stored schedule); a newer line replaces it.
          const lines = new Map((sched?.games || []).filter((g) => g.odds != null).map((g) => [String(g.id), g.odds]));
          const games = (got.games || []).map((g) => (g.odds == null && lines.has(String(g.id)) ? { ...g, odds: lines.get(String(g.id)) } : g));
          sched = { slate, games, ...(got.extra || {}), fetchedAt: got.fetchedAt || new Date().toISOString() };
          await writeJson(path, sched);
          fetched = true;
        }
      } catch (err) {
        console.error(`[${sport}] schedule fetch failed:`, err?.message || err);
        if (!sched) throw err;
      }
    }
    let stored = 0;
    if (results && sched?.games) {
      for (const g of sched.games) {
        if (!g.final) continue;
        if (await readJson(P.result(slate, g.id))) continue;
        try {
          const sum = await cfg.fetchSummary(g.id);
          if (sum?.final && sum.players?.length) { await writeJson(P.result(slate, g.id), { ...sum, storedAt: new Date().toISOString() }); stored++; }
        } catch (err) { console.error(`[${sport}] summary fetch failed:`, g.id, err?.message || err); }
      }
    }
    if (fetched || stored) await writeJson(P.refreshMeta, { at: new Date().toISOString(), slate, games: sched?.games?.length || 0, finals: (sched?.games || []).filter((g) => g.final).length, resultsStored: stored });
    return { schedule: sched, fetched, resultsStored: stored };
  }

  async function loadResults(slate, games) {
    const out = {};
    await Promise.all((games || []).filter((g) => g.final).map(async (g) => { const r = await readJson(P.result(slate, g.id)); if (r) out[g.id] = r; }));
    return out;
  }

  // The sheets index is read past the cache: an OCR job writes it page by page from another
  // route's module instance, and the panel polls it.
  const readIndex = (s) => readJson(P.index(s), { fresh: true });

  // A pending read no page has moved for OCR_STALE_MS died with its process (a deploy, an out-of-memory kill): the job lives
  // in memory only. It lists as failed, so the panel stops polling and offers "Read again", and the board reads the sheet
  // through the cache. Nothing is written here: the index's writers alone change it, one at a time (`withIndex`). The job
  // map is no witness, the status route may hold another module instance.
  const settled = (x) => (x.ocr?.status === 'pending' && Date.now() - Date.parse(x.ocr.at || x.ocr.startedAt || x.at) > OCR_STALE_MS
    ? { ...x, ocr: { ...x.ocr, status: 'failed', error: 'The read was interrupted (the server restarted)' } } : x);
  async function listSheets(slate) {
    const idx = await readIndex(slate);
    return (idx?.sheets || []).map(settled);
  }

  const newId = (at) => `${at.slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
  const entryOf = ({ id, fileName, at, source, rows, sheets = [], warnings = [], pages = null, preview = null, ocr = null }) => ({
    id, fileName, at, source, rows: rows.length, groups: cfg.countByGroup(rows), layouts: [...new Set(sheets.map((x) => x.layout))], warnings: warnings.slice(0, 20),
    players: new Set(rows.map((r) => r.player)).size, teams: [...new Set(rows.map((r) => r.team).filter(Boolean))].sort(), pages, preview: preview ? preview.slice(0, 12) : null, ...(ocr ? { ocr } : {}),
  });
  // The index is read, changed and written back by the uploads, the deletes and an OCR job's page reports (minutes of
  // them): one at a time per index (`withIndex`), or the later write puts back the copy it read and an upload that had
  // answered ok is on no list.
  const putEntry = (s, entry) => withIndex(P.index(s), async () => {
    const idx = (await readIndex(s)) || { sheets: [] };
    idx.sheets = [...idx.sheets.filter((x) => x.id !== entry.id), entry].sort((a, b) => a.at.localeCompare(b.at));
    await writeJson(P.index(s), idx);
  });
  const patchEntry = (s, id, patch) => withIndex(P.index(s), async () => {
    const idx = (await readIndex(s)) || { sheets: [] };
    const cur = idx.sheets.find((x) => x.id === id);
    if (!cur) return null;
    const next = typeof patch === 'function' ? patch(cur) : { ...cur, ...patch };
    idx.sheets = idx.sheets.map((x) => (x.id === id ? next : x));
    await writeJson(P.index(s), idx);
    return next;
  });

  /**
   * Store a cheat sheet for the slate its name says, or the one given, or today's. A file with
   * the name of one already stored replaces it. A PDF made of pictures (no text to parse) is
   * read by OCR in the background when the sport knows the layout (`cfg.parseOcrPages`): the
   * sheet is registered at once with `ocr.status` pending and its rows land when the read is done.
   */
  async function ingestCheatSheet({ buffer, text, fileName, slate = null, source = 'upload' }) {
    const s = slate || await cfg.slateFromFileName(fileName);
    // A PDF's pages become tables first; the first rows read are kept with the sheet so the
    // layout can be checked on the site when nothing parses.
    let tables = null;
    if (/\.pdf$/i.test(fileName || '')) {
      try { tables = await pdfTables(buffer); }
      catch (err) { return { ok: false, fileName, slate: s, warnings: [`Could not read the PDF: ${err.message}`], rows: 0 }; }
    }
    const parsed = cfg.parseCheatSheet({ buffer, text, fileName, tables });
    const preview = tables ? tables.flatMap((t) => t.rows.filter((r) => r.some((c) => String(c).trim())).map((r) => r.join(' | '))).slice(0, PREVIEW_ROWS) : null;
    const pages = tables ? tables.length : null;
    const at = new Date().toISOString();
    const idx = (await readIndex(s)) || { sheets: [] };
    const existing = idx.sheets.find((x) => x.fileName === fileName);
    const id = existing?.id || newId(at);
    if (!parsed.rows.length) {
      // Pictures of tables: read them with OCR when the sport has a layout for it.
      const images = tables ? pdfImages(buffer) : [];
      if (images.length && images.length >= (pages || 1) && cfg.parseOcrPages) {
        await writeBlob(P.sheetPdf(s, id), new Blob([buffer], { type: 'application/pdf' }), 'application/pdf');
        const ocr = { status: 'pending', page: 0, pages: Math.min(images.length, OCR_MAX_PAGES), startedAt: at };
        const entry = entryOf({ id, fileName, at, source, rows: [], pages: images.length, ocr });
        await putEntry(s, entry);
        await writeJson(P.sheet(s, id), { id, fileName, at, source, slate: s, rows: [], sheets: [], warnings: [], preview: null, pages: images.length, ocr });
        startOcrJob(s, id, buffer);
        return { ok: true, pending: true, replaced: !!existing, ...entry, slate: s };
      }
      return { ok: false, fileName, slate: s, warnings: parsed.warnings, rows: 0, preview, pages };
    }
    await writeJson(P.sheet(s, id), { id, fileName, at, source, slate: s, rows: parsed.rows, sheets: parsed.sheets, warnings: parsed.warnings, preview, pages });
    const entry = entryOf({ id, fileName, at, source, rows: parsed.rows, sheets: parsed.sheets, warnings: parsed.warnings, pages, preview });
    await putEntry(s, entry);
    return { ok: true, replaced: !!existing, ...entry, slate: s };
  }

  /**
   * The PropFinder players as a roster for name matching: [{ name, team, pos }], from the
   * slate's pull, else the nearest slate's (`cfg.nearSlates`; rosters barely move week to week).
   */
  async function rosterFor(s) {
    for (const slate of [s, ...(cfg.nearSlates ? cfg.nearSlates(s) : [])]) {
      const pf = await readJson(P.propfinder(slate));
      const roster = (pf?.data?.players || []).map((p) => ({ name: p.name, team: p.team || null, pos: p.pos || null })).filter((p) => p.name);
      if (roster.length) return roster;
    }
    return [];
  }

  /** Start the OCR read of a stored image PDF in the background (one job per sheet at a time). */
  function startOcrJob(s, id, buffer) {
    const key = P.sheet(s, id);
    if (ocrJobs.has(key)) return ocrJobs.get(key);
    const job = runOcrJob(s, id, buffer).catch((err) => console.error(`[${sport}] OCR job failed:`, err)).finally(() => ocrJobs.delete(key));
    ocrJobs.set(key, job);
    return job;
  }

  async function runOcrJob(s, id, buffer) {
    let pages;
    try {
      pages = await ocrPdf(buffer, {
        maxPages: OCR_MAX_PAGES,
        onPage: async (n, total) => { await patchEntry(s, id, (cur) => ({ ...cur, ocr: { ...(cur.ocr || {}), status: 'pending', page: n, pages: total, at: new Date().toISOString() } })).catch(() => {}); },   // `at`: the job's heartbeat (listSheets)
      });
      await writeJson(P.sheetOcr(s, id), { id, at: new Date().toISOString(), pages });
    } catch (err) {
      console.error(`[${sport}] OCR read failed:`, err);
      await patchEntry(s, id, (cur) => ({ ...cur, ocr: { ...(cur.ocr || {}), status: 'failed', error: String(err?.message || err), finishedAt: new Date().toISOString() } }));
      return;
    }
    await parseOcrSheet(s, id, pages);
  }

  /** Turn a sheet's OCR words into its rows and store them (the read's outcome on the index entry). */
  async function parseOcrSheet(s, id, pages) {
    const cur = await readJson(P.sheet(s, id));
    if (!cur || cur.deleted) return null;
    const finishedAt = new Date().toISOString();
    try {
      const roster = await rosterFor(s);
      const schedule = (await readJson(P.schedule(s)))?.games || [];
      const parsed = cfg.parseOcrPages(pages, { roster, schedule: schedule.map((g) => ({ away: g.away, home: g.home })) });
      const warnings = [...(parsed.warnings || [])];
      if (!roster.length) warnings.unshift('No PropFinder pull for this slate yet: names were kept as the OCR read them. Pull PropFinder, then "Read again" to match them.');
      const ocr = { status: parsed.rows.length ? 'done' : 'failed', page: pages.length, pages: pages.length, startedAt: cur.ocr?.startedAt || cur.at, finishedAt, games: parsed.games || [], roster: roster.length, ...(parsed.rows.length ? {} : { error: 'No prop rows read from the pages' }) };
      const preview = parsed.preview || null;
      const sheet = { ...cur, rows: parsed.rows, sheets: [{ name: 'ocr', layout: 'ocr', rows: parsed.rows.length }], warnings, preview, pages: pages.length, ocr, meta: parsed.meta || null };
      await writeJson(P.sheet(s, id), sheet);
      const entry = entryOf({ id, fileName: cur.fileName, at: cur.at, source: cur.source, rows: parsed.rows, sheets: sheet.sheets, warnings, pages: pages.length, preview, ocr });
      await putEntry(s, entry);
      return entry;
    } catch (err) {
      console.error(`[${sport}] OCR parse failed:`, err);
      return patchEntry(s, id, (c) => ({ ...c, ocr: { ...(c.ocr || {}), status: 'failed', error: String(err?.message || err), finishedAt } }));
    }
  }

  /**
   * Read a stored image PDF again: from its stored OCR words (a re-parse, seconds) unless
   * `full`, which runs OCR over the stored PDF once more. Returns the index entry, or null.
   */
  async function rereadSheet(s, id, { full = false } = {}) {
    const idx = (await readIndex(s)) || { sheets: [] };
    const cur = idx.sheets.find((x) => x.id === id);
    if (!cur) return null;
    if (ocrJobs.has(P.sheet(s, id))) return { ...cur, running: true };
    if (!full) {
      const words = await readJson(P.sheetOcr(s, id));
      if (words?.pages?.length) return parseOcrSheet(s, id, words.pages);
    }
    const blob = await readBlob(P.sheetPdf(s, id));
    if (!blob) return { ...cur, error: 'The PDF is not stored for this sheet' };
    const buffer = Buffer.from(await blob.arrayBuffer());
    const entry = await patchEntry(s, id, (c) => ({ ...c, ocr: { ...(c.ocr || {}), status: 'pending', page: 0, startedAt: new Date().toISOString(), at: undefined, error: undefined } }));
    startOcrJob(s, id, buffer);
    return { ...entry, pending: true };
  }

  async function deleteSheet(slate, id) {
    const found = await withIndex(P.index(slate), async () => {
      const idx = (await readIndex(slate)) || { sheets: [] };
      if (!idx.sheets.find((x) => x.id === id)) return false;
      idx.sheets = idx.sheets.filter((x) => x.id !== id);
      await writeJson(P.index(slate), idx);
      return true;
    });
    if (found) await writeJson(P.sheet(slate, id), { id, deleted: true, rows: [] });
    return found;
  }

  async function loadSheets(slate) {
    const idx = await listSheets(slate);
    // A sheet an OCR job is filling is read past the cache, so its rows reach the board at once;
    // once the index says the read is done (or failed) the stored file no longer changes, so it
    // is read through the cache like any other, unless the cached copy is still the pending one.
    const files = await Promise.all(idx.map(async (x) => {
      const pending = x.ocr?.status === 'pending';
      let file = await readJson(P.sheet(slate, x.id), { fresh: pending });
      if (!pending && x.ocr && file?.ocr?.status !== x.ocr.status) file = await readJson(P.sheet(slate, x.id), { fresh: true });
      return file;
    }));
    return files.filter((f) => f && !f.deleted);
  }

  /** Pull PropFinder for the slate's teams and store it; the outcome goes to <sport>/meta/propfinder-pull.json. */
  async function pullPropfinder(slate, { force = false } = {}) {
    const at = new Date().toISOString();
    const done = async (r) => { await writeJson(P.pfMeta, { at, slate, ...r }); return { at, slate, ...r }; };
    if (!cfg.propfinderConfigured()) return done({ ok: false, skipped: 'PropFinder credentials are not configured (PROPFINDER_EMAIL / PROPFINDER_PASSWORD)' });
    const { schedule } = await ensureSchedule(slate, { results: false });
    if (!schedule?.games?.length) return done({ ok: false, skipped: 'no games in the slate' });
    if (!force) {
      const last = await readJson(P.pfMeta);
      if (last?.ok && cfg.sameSlate(last.slate, slate) && last.at && Date.now() - Date.parse(last.at) < 30 * 60 * 1000) return { at: last.at, slate, ok: true, skipped: 'pulled in the last 30 minutes' };
    }
    try {
      const pulled = await cfg.pullSlate({ season: cfg.seasonOf(slate), games: schedule.games, at, week: slate?.week ?? null });
      if (!pulled.ok) return done(pulled);
      const { data: { extra, pages, defensiveMatchups, bookLines, ...data }, ...meta } = pulled;
      // The books' own lines (cfg's `bookLineMarkets`): a snapshot a pull, the day's first kept and the latest
      // BOOK_SNAPSHOTS - 1 after it (the opening line and the ones nearest tip), with when each was taken against the slate's tips.
      if (bookLines?.length) {
        try {
          const prev = await readJson(P.bookLines(slate)); // a failed read skips this snapshot rather than dropping the stored ones
          const firstTip = schedule.games.map((g) => g.date).filter(Boolean).sort()[0] || null;
          const snap = { at, beforeTip: firstTip ? at < firstTip : null, players: bookLines };
          const snaps = [...(prev?.snapshots || []), snap];
          const kept = snaps.length > BOOK_SNAPSHOTS ? [snaps[0], ...snaps.slice(-(BOOK_SNAPSHOTS - 1))] : snaps;
          await writeJson(P.bookLines(slate), { slate, firstTip, snapshots: kept }, { gzip: true });
          meta.bookLines = { players: bookLines.length, withConsensus: bookLines.filter((p) => Object.values(p.markets).some((m) => m.consensus)).length, snapshots: kept.length };
        } catch (err) { console.error(`[${sport}] book lines not stored:`, err?.message || err); }
      }
      if (defensiveMatchups) await writeJson(P.propfinderDefensiveMatchups(slate), { at, slate, ...defensiveMatchups }, { gzip: true });
      // The kept cheat-sheet pages (the league's `pages`): one file a page beside the pull, and their digest for the board
      // (cfg.digestPages, keyed to the pull's `at`: withPages reads it).
      if (pages) {
        meta.pages = {};
        for (const [name, got] of Object.entries(pages)) { await writeJson(P.propfinderPage(slate, name), { at, slate, name, data: got }, { gzip: true }); meta.pages[name] = { at, rows: Array.isArray(got) ? got.length : got && typeof got === 'object' ? Object.fromEntries(Object.entries(got).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])) : null }; }
        if (cfg.digestPages) {
          try { const digest = cfg.digestPages(pages, { at: meta.at || at }); if (digest) await writeJson(P.propfinderPagesDigest(slate), digest, { gzip: true }); } catch (err) { console.error(`[${sport}] pages digest failed:`, err?.message || err); }
        }
      }
      if (extra) {
        // A team at a time, so one team's figures are in memory and in a file at once.
        const counts = { players: 0, games: 0, otherProps: 0, teams: 0, teamRows: 0 }; const players = {};
        for (const abbr of extra.abbrs) {
          const x = extra.of(abbr);
          await writeJson(P.propfinderExtra(slate, abbr), { at, slate, team: abbr, ...x }, { gzip: true });
          for (const k of new Set([...Object.keys(counts), ...Object.keys(x.counts)])) counts[k] = (counts[k] || 0) + (x.counts[k] || 0);
          for (const [id, p] of Object.entries(x.players)) players[id] = [p.name, abbr];
        }
        await writeJson(P.propfinderExtraIndex(slate), { at, slate, counts, players }, { gzip: true });
        meta.extra = counts;
      }
      // Every line keeps where it opened, and a started game keeps its lines from before tip (lib/picks/line-history.js).
      let stored = { ...meta, slate, data };
      // The sport opts in (`lineHistory`, the NBA's): the previous pull is read whole beside the new one, too much heap for the NFL's.
      if (cfg.lineHistory) try {
        const prev = await readJson(P.propfinder(slate), { fresh: true });
        const sameNight = prev?.data?.players && cfg.sameSlate(prev.slate, slate);
        const carried = carryForward(sameNight ? prev : null, stored, { games: schedule.games, now: at });
        stored = carried.pull; meta.carried = carried.carried;
      } catch (err) { console.error(`[${sport}] carrying the lines forward failed:`, err?.message || err); }
      // Stored gzipped: the NFL pull outgrew the bucket's 15 MB file limit on 2026-10-28 (readJson reads it back as is).
      await writeJson(P.propfinder(slate), { ...stored, ...meta }, { gzip: true });
      return done(meta);
    } catch (err) {
      console.error(`[${sport}] PropFinder pull failed:`, err);
      return done({ ok: false, error: String(err?.message || err) });
    }
  }

  /**
   * What the pull kept beside the board (`extra`): with `player` (his PropFinder id or his name) his own fields, every
   * game's other figures and the lines of the markets the board does not settle; with `team` (ABBR) its stats rows as
   * published; with neither the counts and the players kept (id, name, team). null when the slate has no extra file.
   */
  async function extraFor(slate, { player = null, team = null } = {}) {
    const index = await readJson(P.propfinderExtraIndex(slate));
    if (!index) return null;
    const out = { at: index.at, slate: index.slate, counts: index.counts };
    if (player) {
      const want = String(player); const key = normName(want);
      const ids = Object.entries(index.players || {}).filter(([id, [name]]) => id === want || normName(name) === key);
      const files = new Map();
      out.players = {};
      for (const [id, [, abbr]] of ids) {
        if (!files.has(abbr)) files.set(abbr, await readJson(P.propfinderExtra(slate, abbr)));
        const p = files.get(abbr)?.players?.[id];
        if (p) out.players[id] = p;
      }
    }
    if (team) { const abbr = String(team).toUpperCase(); const x = await readJson(P.propfinderExtra(slate, abbr)); out.teams = x?.teams?.[abbr] ? { [abbr]: x.teams[abbr] } : {}; }
    if (!player && !team) out.players = Object.entries(index.players || {}).map(([id, [name, abbr]]) => ({ id, name, team: abbr }));
    return out;
  }

  /** The Defensive Matchups route's stored answer for the slate ({ at, slate, path, rows, answer }), or null. */
  async function defensiveMatchupsFor(slate) {
    return readJson(P.propfinderDefensiveMatchups(slate));
  }

  /** The board for a slate: schedule (refreshed when stale), the sheets, the PropFinder file and the finished games. */
  async function boardFor(slate, { refresh = true } = {}) {
    let schedule = await readJson(P.schedule(slate));
    if (refresh || !schedule) {
      try { ({ schedule } = await ensureSchedule(slate)); } catch (err) { if (!schedule) return { ...slate, games: [], plays: 0, notes: [`The slate's schedule could not be fetched: ${err.message}`], sources: { sheets: [], propfinder: null, results: 0 }, error: err.message }; }
    }
    // The league injury feed, read again every INJURIES_FRESH_MS while the slate is live, so a scratch an hour before tip reaches the board.
    const { feed } = refresh ? await ensureInjuries(slate, { schedule }) : { feed: cfg.fetchInjuries ? await readJson(P.espnInjuries(slate)) : null };
    // The starting lineups (RotoWire, the NBA), read again every LINEUPS_FRESH_MS until the night's games start: "Lineup confirmed" beside a team.
    const { feed: lineupFeed } = refresh ? await ensureLineups(slate, { schedule }) : { feed: cfg.fetchLineups ? await readJson(P.lineups(slate)) : null };
    const games = schedule?.games || [];
    const [sheets, pf, results, calibration] = await Promise.all([loadSheets(slate), pfFor(slate), loadResults(slate, games), loadCalibration()]);
    // The lineups reach the numbers too (the NBA cocktail's `lineup`: tonight's five against his role), so the board is kept per read of them.
    const board = boardMemo.get([schedule, pf, calibration, lineupFeed, ...sheets, ...games.map((g) => results[g.id] || null)], () => cfg.buildBoard({ ...slate, season: cfg.seasonOf(slate), games, sheets, pf, results, calibration, lineups: lineupsOf(lineupFeed) }));
    const { games: _g, fetchedAt, slate: _s, ...extra } = schedule || {};
    return { ...board, ...extra, label: cfg.slateLabel(slate), scheduleAt: fetchedAt || null, injuriesAt: feed?.at || null, injuriesFetchedAt: feed?.fetchedAt || null, lineups: lineupsOf(lineupFeed, slate) };
  }

  /**
   * One player's card data from the slate's PropFinder pull: his logs (newest first), his lines,
   * the game he plays and what the opponent gives up at his position (rows + ranks, the league's
   * average per position beside them and the last-N windows), or null. `board` is his entry on the
   * slate's board (sidesOf in board.js: the spot his environment is read at, the side's scale, his
   * ranges and ladders per market, his plays), so the card shows the board's projection and ladder
   * whichever view opened it; null when the board has no row for him.
   */
  async function playerFor(slate, key) {
    const [pfStored, schedule, lineupFeed] = await Promise.all([pfFor(slate), readJson(P.schedule(slate)), cfg.fetchLineups ? readJson(P.lineups(slate)) : null]);
    // The starting lineups' outs (RotoWire's, the NBA), then the stored box scores settle who played: the board reads the pull
    // the same way (buildBoard), so a player the lineups rule out is Out on his card and his teammates' cards read without him.
    const pf = applyBoxScores(applyLineupOuts(pfStored, lineupsOf(lineupFeed), { season: cfg.seasonOf(slate) }), schedule?.games || [], await loadResults(slate, schedule?.games || []));
    const players = pf?.data?.players || [];
    const p = players.find((x) => x.key === key) || null;
    if (!p) return null;
    let board = null;
    try {
      const built = await boardFor(slate, { refresh: false });
      const bg = (built.games || []).find((x) => x.away === p.team || x.home === p.team) || null;
      const side = bg?.sides?.[p.team] || null;
      const bp = side?.players?.find((x) => x.key === key) || null;
      // The card reads his with / without glance (`woSplit`, unless he is `out`) and his minutes and lineup read (the
      // projection's hover) off this entry once the payload lands, as it read them off the opener's side player.
      if (bp) board = { k: side.allowed?.k ?? null, envPos: bp.envPos || null, slot: bp.slot || null, depth: bp.depth || null, scale: bp.scale || {}, teamProj: side.teamProj || {}, share: side.share ?? null, ranges: bp.ranges || {}, ladders: bp.ladders || {}, plays: bp.plays || [], woSplit: bp.woSplit || null, woBy: bp.woBy || null, out: !!bp.out, minutes: bp.minutes || null, lineup: bp.lineup || null, recipe: Object.fromEntries(Object.entries(bp.own || {}).map(([k, v]) => [k, recipeOf(v)]).filter(([, v]) => v)) };   // `recipe`: his decayed rate × minutes per stat, for the card's "tonight" hover
    } catch (err) {
      console.warn(`[${sport}] player card: the board could not be built:`, err.message);
    }
    const g = (schedule?.games || []).find((x) => x.away === p.team || x.home === p.team) || null;
    const opp = g ? (g.away === p.team ? g.home : g.away) : null;
    const defense = pf?.data?.defense || null;
    const META = ['gp', 'season', 'prior', 'priorSeason', 'lastN', 'held'];
    const tableOf = (d) => (opp && d?.teams?.[opp] ? Object.fromEntries(Object.entries(d.teams[opp]).map(([pos, row]) => [pos, Object.fromEntries(Object.entries(row).map(([k, v]) => [k, META.includes(k) ? v : { value: v, rank: d.ranks?.[opp]?.[pos]?.[k] ?? null }]))])) : null);
    const allowed = tableOf(defense);
    const windows = {};
    for (const [k, w] of Object.entries(defense?.windows || {})) { const t = tableOf(w); if (t) windows[k] = { rows: t, league: w.league || null, count: w.count || null, lastN: w.lastN, season: w.season || null }; }
    // Last season's full table, the tab the card compares the season table against.
    const priorRows = defense?.prior ? tableOf(defense.prior) : null;
    const prior = priorRows ? { rows: priorRows, league: defense.prior.league || null, count: defense.prior.count || null, season: defense.prior.season || null } : null;
    const games = [...(p.games || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    // His games without the key teammates out tonight (the card's "w/o" split) and his team's report.
    const season = cfg.seasonOf(slate);
    const wo = withoutOf({ ...p, games }, absentByTeam(pf)[p.team], { season: cfg.withoutSeason ? season : null });
    const injuries = (pf?.data?.injuries?.rows || []).filter((r) => r.team === p.team);
    // With and without each regular teammate (PropFinder's Lineup Lab as far as the logs reach).
    // `withoutSeason` (the NBA): this season's games for this team alone, as the Without a player and Teammates out tabs count.
    const mates = players.filter((x) => x.team === p.team);
    const cut = cfg.withoutSeason ? teamSeason(mates, p.team, season) : null;
    const teammates = cut ? teammateSplits(cut.find((x) => x.key === p.key), cut, { season }) : teammateSplits({ ...p, games }, mates, { season });
    const eachOut = cut ? outTiles(cut, p.key, (x) => healthOf(x.injury, x.injuryDetail) === 'Out', season) : [];
    // No game without all of them at once: the largest group who sat together leads the tiles.
    const group = cut && !(wo?.absent.length > 1) ? outGroup(cut, p.key, eachOut, season) : null;
    const withoutEach = group ? [group, ...eachOut] : eachOut;
    return {
      player: { id: p.id, name: p.name, key: p.key, team: p.team, pos: p.pos, status: p.status, injury: p.injury, injuryDetail: p.injuryDetail || null, injuryFrom: p.injuryFrom || null, injuryRaw: p.injuryRaw || null, injuryDate: p.injuryDate || null, injuryStale: p.injuryStale || null, injuryPlayed: p.injuryPlayed || null, injuryListed: p.injuryListed || null, injuryEspn: p.injuryEspn || null, override: p.injuryOverride || null },
      without: wo ? { absent: wo.absent, names: shortNames(wo.absent), n: wo.n, weight: withoutWeight(wo.n), gameIds: wo.games.map((x) => x.gameId) } : null,
      injuries, teammates, withoutEach,
      games, props: p.props || [], game: g ? { id: g.id, date: g.date, away: g.away, home: g.home, final: !!g.final } : null,
      opp, venue: g ? (g.home === p.team ? 'H' : 'A') : null, allowed, league: defense?.league || null, windows, prior, count: defense?.count || null, pulledAt: pf?.at || null, season: cfg.seasonOf(slate),
      board,
    };
  }

  /** The shuffle for a slate and market: every player read at every height of the bar (lib/picks/shuffle.js). */
  async function shuffleFor(slate, market) {
    if (!cfg.shuffleOf) return null;
    const board = await boardFor(slate, { refresh: false });
    const [pf, results] = await Promise.all([pfFor(slate), loadResults(slate, board.games || [])]);
    const games = board.games || [];
    return shuffleMemo.get([market, board.games, pf, ...games.map((g) => results[g.id] || null)], () => cfg.shuffleOf({ market, board, pf, season: cfg.seasonOf(slate), results }));
  }

  /**
   * One slate replayed from its stored files and graded (lib/picks/scorecard.js), each player's
   * PropFinder log cut before his game so a later pull cannot leak the game into its own read.
   * A slate whose games have all finished is kept for ten minutes. The board is replayed without the
   * calibration: the scorecard grades the chances as the board states them, and the calibration is learned from them.
   */
  async function gradeSlate(slate) {
    const key = slateKey(slate);
    const hit = scoreMemo.get(key);
    if (hit && Date.now() - hit.at < SCORE_MEMO_MS) return hit.value;
    const schedule = await readJson(P.schedule(slate));
    const games = schedule?.games || [];
    const label = cfg.slateLabel(slate);
    let value;
    // A finished slate's pull is read for its grade alone and not kept: a season graded in one go held every night's.
    if (!games.some((g) => g.final)) value = { key, label, games: games.length, finals: 0, graded: 0, plays: [], rungs: [] };
    else {
      const [sheets, pf, results, lineupFeed] = await Promise.all([loadSheets(slate), readJson(P.propfinder(slate), { keep: !games.every((g) => g.final) }), loadResults(slate, games), cfg.fetchLineups ? readJson(P.lineups(slate)) : null]);
      const cut = asOf(pf, games);
      const season = cfg.seasonOf(slate);
      // The night's last read of the starting fives (kept per slate) as the board had it before tip.
      const board = cfg.buildBoard({ ...slate, season, games, sheets, pf: cut, results, lineups: lineupsOf(lineupFeed) });
      const actualOf = cfg.actualFor && cfg.statOf
        ? (g, p, market) => { const line = cfg.actualFor(results[g.id], p); return line === undefined ? undefined : line && line.played !== false ? cfg.statOf(line, market) : null; }
        : null;
      value = gradeBoard(board, { key, label, actualOf });
      // The board's projection against the books' consensus line (book-lines.json, the latest snapshot before the first tip,
      // else the first): every finished player-market both carry, with what he got (`vsBookOf` sums them).
      if (actualOf) {
        const bl = await readJson(P.bookLines(slate)).catch(() => null);
        if (bl?.snapshots?.length) value.vsBook = vsBookRows(board, bl, actualOf);
      }
      // The windows of each player's own results as predictors of his figure, beside the board's read.
      if (actualOf && cfg.ownWindows) value.pred = gradePredictors(board, cut, { key, season, actualOf, ownWindows: cfg.ownWindows });
    }
    // Each game's ET day and whether it is final, for a scorecard of one day inside a longer slate (an NFL week).
    value.gameDays = games.map((g) => ({ id: String(g.id), day: etDate(g.date), final: !!g.final }));
    if (games.length && games.every((g) => g.final)) scoreMemo.set(key, { at: Date.now(), value });
    return value;
  }

  /**
   * The scorecard over the slates given: every finished game's plays and ladders graded, summarised. With the sport's
   * calibration on, the report carries it as learned from these slates (`calibration`), and `save` (the season to
   * date) stores it for the board, never rewriting a copy that says the same.
   */
  async function scorecardFor(slates, range = {}, { save = false, rows = false, day = null } = {}) {
    const graded = [];
    for (const s of slates) graded.push(await gradeSlate(s));   // one slate at a time: each reads several files
    const done = (day ? graded.map((g) => cutToDay(g, day)) : graded).filter((g) => g.finals);
    const report = summarize(done, { ...range, markets: cfg.marketKeys || null, labels: cfg.marketLabels || null });
    const vb = done.flatMap((g) => (g.vsBook || []).map((r) => ({ ...r, slate: g.key })));
    if (vb.length) { report.vsBook = vsBookOf(vb); if (rows) report.vsBookRows = vb; }
    if (cfg.calibrate && !day) {
      // The reliable chance per market rides with the calibration (lib/picks/reliability.js): the board colours by it.
      const next = { ...calibrationOf(done, { marketRead: cfg.marketRead || null }), reliability: reliabilityOf(done) };
      let stored = null;
      if (save) {
        // The copy in hand first: a read past the cache hands the board a new object each time, and its memo (keyed on the
        // calibration's identity) would miss after every save that wrote nothing.
        const held = await readJson(P.calibration).catch(() => null);
        const cur = sameCalibration(held, next) ? held : await readJson(P.calibration, { fresh: true }).catch(() => null);
        if (sameCalibration(cur, next)) stored = cur;
        else if (next.plays || next.rungs) { await writeJson(P.calibration, { ...next, source: 'graded nights' }); stored = next; }
      }
      report.calibration = { ...next, stored: !!stored };
      report.reliability = next.reliability;
    }
    // Every graded chance as the board stated it, for a look offline (`?rows=1`): the plays and the ladders' rungs.
    if (rows) {
      report.rows = {
        plays: done.flatMap((g) => g.plays.map((x) => ({ slate: g.key, game: x.game, key: x.key, market: x.market, side: x.side, line: x.line, p: x.raw ?? x.p, odds: x.odds, onBoard: x.onBoard, hit: x.hit, actual: x.actual }))),
        rungs: done.flatMap((g) => g.rungs.map((r) => ({ slate: g.key, key: r.key, market: r.market, line: r.line, p: r.raw ?? r.p, model: r.model, emp: r.emp, odds: r.odds, underOdds: r.underOdds ?? null, books: r.books || 0, noVig: r.noVig ?? null, proj: r.proj ?? null, main: r.main, hit: r.hit, actual: r.actual ?? null }))),
      };
    }
    return report;
  }

  /** Where the slate's data stands, for the Data sources panel and the start screen. */
  async function statusFor(slate) {
    const [schedule, sheets, pf, pfMeta, refresh, espn] = await Promise.all([readJson(P.schedule(slate)), listSheets(slate), readJson(P.propfinder(slate)), readJson(P.pfMeta), readJson(P.refreshMeta), cfg.fetchInjuries ? readJson(P.espnInjuries(slate)) : null]);
    const games = schedule?.games || [];
    const slateTeams = new Set(games.flatMap((g) => [g.away, g.home]));
    const espnRows = (espn?.rows || []).filter((r) => slateTeams.has(r.team));
    const finals = games.filter((g) => g.final);
    const results = (await Promise.all(finals.map((g) => readJson(P.result(slate, g.id))))).filter(Boolean).length;
    return {
      slate, label: cfg.slateLabel(slate),
      schedule: schedule ? { games: games.length, finals: finals.length, fetchedAt: schedule.fetchedAt, nextStart: games.filter((g) => !g.final).map((g) => g.date).sort()[0] || null } : null,
      results, sheets,
      propfinder: { configured: cfg.propfinderConfigured(), file: pf ? { at: pf.at, players: pf.players, withProps: pf.withProps, withGames: pf.withGames, defenseTeams: pf.defenseTeams, depthCharts: pf.depthCharts ?? null, depthFrom: pf.depthFrom || null, extra: pf.extra || null, pages: pf.pages || null, injuries: pf.injuries || null, missingTeams: pf.missingTeams || [], fieldsSeen: pf.fieldsSeen || null, samples: pf.samples || null, defensiveMatchups: pf.defensiveMatchups || null } : null, last: pfMeta || null },
      refresh: refresh || null,
      injuries: cfg.fetchInjuries ? (espn ? { source: 'espn', at: espn.at, fetchedAt: espn.fetchedAt, league: espn.rows.length, slate: espnRows.length, ...injuryCounts(espnRows) } : { source: 'espn', at: null }) : null,
    };
  }

  /** The anonymous-refresh throttle marker: true when a public call may run now. */
  async function publicRefreshAllowed(minGapMs) {
    const last = await readJson(P.publicMarker);
    if (last?.at && Date.now() - Date.parse(last.at) < minGapMs) return { ok: false, lastRun: last.at };
    await writeJson(P.publicMarker, { at: new Date().toISOString() });
    return { ok: true };
  }

  return { P, extraFor, defensiveMatchupsFor, ensureSchedule, ensureInjuries, ensureLineups, loadResults, listSheets, ingestCheatSheet, rereadSheet, deleteSheet, playerFor, loadSheets, pullPropfinder, pfFor, loadOverrides, setOverride, boardFor, shuffleFor, gradeSlate, scorecardFor, loadCalibration, statusFor, publicRefreshAllowed, resolveSlate: cfg.resolveSlate, slateLabel: cfg.slateLabel };
}
