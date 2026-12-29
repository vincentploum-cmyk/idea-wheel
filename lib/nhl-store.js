// Server-only storage for the NHL prop model.
//
// Everything lives in one private Supabase Storage bucket, written with the
// service-role key from API routes that first verify the caller is an NHL
// admin. No SQL migration is needed: the bucket is created on first use.
//
//   nhl-model/
//     runs/<runId>/manifest.json   summary shown in Run History
//     runs/<runId>/results.json    projection snapshot at save time
//     runs/<runId>/inputs/<slot>   original .xlsx uploads, one per slot
import { gzipSync, gunzipSync } from 'zlib';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { isNhlAdmin, AUTH_COOKIE_RE } from './nhl-admin';

export { isNhlAdmin };

export const NHL_BUCKET = process.env.NHL_MODEL_BUCKET || 'nhl-model';

// Upload slots the model understands (keys match the client).
export const NHL_SLOTS = ['season', 'l5', 'hist', 'playerStats', 'lineups', 'pace', 'rankings', 'boxScores'];

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const RUN_ID_RE = /^\d{8}-\d{6}-[a-z0-9]{4,8}$/;

// Local development only: NHL_DEV_USER_EMAIL=you@x.com skips the Supabase
// session check, and NHL_STORE_DRIVER=fs keeps runs in ./.nhl-data instead of
// Supabase Storage. Both are ignored in production builds.
const DEV = process.env.NODE_ENV === 'development';

// ── In-process caches ───────────────────────────────────────────────────────
// Render runs one instance and every write goes through this module, so a
// short memory cache is safe: writes invalidate their own path, and the TTL
// bounds staleness if another process ever writes the bucket.
const SESSION_TTL_MS = 60 * 1000;
const JSON_TTL_MS = 10 * 60 * 1000;
const JSON_MAX = 1000;
// ... and up to this many characters of JSON in all (a parsed file weighs about its text). Counted by entry alone, a night's
// NBA pull (22-35 MB of JSON) weighed as much as a 2 KB schedule, and some thirty of them took half a gigabyte of the
// server's 1.5 GB heap (2026-12-21). The newest entry always stays, whatever its size.
const JSON_BUDGET = 300 * 1000 * 1000;
const BLOB_TTL_MS = 30 * 60 * 1000;
// Small files (logos, headshots) stay in memory up to this many bytes in all: a slate's rinks
// and tables draw some 700 headshots at 20–40 KB each, so 200 entries thrashed on every scroll.
const BLOB_BUDGET_BYTES = 32 * 1024 * 1024;
const BLOB_ENTRY_MAX = 512 * 1024;
const LIST_TTL_MS = 60 * 1000;
const sessionCache = new Map(); // cookie fingerprint → { user, at }
const jsonCache = new Map();    // path → { value, at, size }, least recently used first
let jsonSize = 0;               // the characters of JSON jsonCache holds
const manifestCache = new Map(); // runs/<id>/manifest.json → { value, at }: small, and read by the hundred (a season's
                                 // scorecard reads every run's), so they never push the data files out of jsonCache
const MANIFEST_MAX = 5000;
const isManifest = (path) => path.startsWith('runs/') && path.endsWith('/manifest.json');
const blobCache = new Map();    // path → { blob, at }, least recently used first
let blobBytes = 0;              // what blobCache holds
const listCache = new Map();    // prefix → { names, at }
const writes = new Map();       // path → number of writes / invalidations seen (guards in-flight reads)
const inflight = new Map();     // path → the read under way, so requests that arrive together share one download
let runsVersion = 0;            // bumps when a run is created or deleted
let dataVersion = 0;            // bumps on every write or invalidation through this module
let nhlVersion = 0;             // the same, the other sports' files and the scheduler's record left out
// What no NHL builder reads. Named by what is left out, so a new NHL folder counts from its first write.
const NOT_NHL = /^(nba|nfl|clv\/nba|meta)\//;

function fresh(entry, ttl) {
  return entry && Date.now() - entry.at < ttl;
}

const writeSeq = (path) => writes.get(path) || 0;

function dropJson(path) {
  const e = jsonCache.get(path);
  if (!e) return;
  jsonSize -= e.size;
  jsonCache.delete(path);
}

/** Keep a JSON value; the hottest entries survive because every hit moves them to the end. */
function remember(path, value, at = Date.now(), size = 0) {
  if (isManifest(path)) {
    manifestCache.delete(path);
    if (manifestCache.size >= MANIFEST_MAX) manifestCache.delete(manifestCache.keys().next().value);
    manifestCache.set(path, { value, at });
    return;
  }
  dropJson(path);
  while (jsonCache.size && (jsonCache.size >= JSON_MAX || jsonSize + size > JSON_BUDGET)) dropJson(jsonCache.keys().next().value);
  jsonCache.set(path, { value, at, size });
  jsonSize += size;
  sweepExpired();
}

// An expired entry is never served again but held its value until a thousand newer ones pushed it out: the pulls' big
// files (an NBA pull, thirty teams' extra logs) stayed in the heap long after their ten minutes. Swept every few writes.
let sinceSweep = 0;
function sweepExpired() {
  if (++sinceSweep < 25) return;
  sinceSweep = 0;
  const now = Date.now();
  for (const [p, e] of jsonCache) if (now - e.at >= JSON_TTL_MS) dropJson(p);
}

/** What the JSON cache holds (tests). */
export function jsonCacheStats() {
  sinceSweep = 25; sweepExpired();
  return { entries: jsonCache.size, size: jsonSize, paths: [...jsonCache.keys()] };
}

function recall(path) {
  // A manifest changes only through this module (putManifest, deleteRun invalidate it), so it never goes stale: a season's
  // scorecard re-listing ~2,500 of them every ten minutes downloaded them all again.
  const manifest = isManifest(path);
  const cache = manifest ? manifestCache : jsonCache;
  const hit = cache.get(path);
  if (!hit || (!manifest && !fresh(hit, JSON_TTL_MS))) return null;
  cache.delete(path);
  cache.set(path, hit);
  return hit;
}

function dropBlob(path) {
  const hit = blobCache.get(path);
  if (!hit) return;
  blobCache.delete(path);
  blobBytes -= hit.blob.size || 0;
}

export function invalidate(path) {
  dataVersion += 1;
  if (!NOT_NHL.test(path)) nhlVersion += 1;
  writes.set(path, writeSeq(path) + 1);
  dropJson(path);
  manifestCache.delete(path);
  inflight.delete(path);   // a read after the write starts its own, never joins the one before it
  dropBlob(path);
  // A write under a prefix may add a name to the listing of any ancestor.
  for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) {
    const prefix = path.slice(0, i);
    listCache.delete(prefix);
    writes.set(prefix, writeSeq(prefix) + 1);
  }
}

/**
 * Changes whenever a file at `path`, or under it (a prefix such as `nba/2026-10-25`), is written or invalidated
 * through this module: a value derived from a folder's files can be kept while this stays the same.
 */
export function pathRevision(path) {
  return writeSeq(path);
}

/** Changes whenever a run is created or deleted; cheap to compare across requests. */
export function runsRevision() {
  return runsVersion;
}

/**
 * Changes whenever anything is written or invalidated through this module (a run too), so a
 * value derived from several stored files can be kept until the next write (lib/memo.js).
 */
export function dataRevision() {
  return dataVersion;
}

/**
 * `dataRevision` for the NHL builders: an NBA lineup read (every five minutes), an NFL injury read or the scheduler's
 * record changes nothing they are made from, and used to throw the slate, the picks and the defense tables away.
 */
export function nhlRevision() {
  return nhlVersion;
}

function runsChanged() {
  runsVersion += 1;
  dataVersion += 1;
  nhlVersion += 1;
  listCache.delete('runs');
}

/**
 * Memoise a derived value on the identity of its inputs. readJson() hands back the
 * same object for a path until it is written or expires, so loaders that merge a
 * few files can skip the merge while every input is the object they saw last time.
 * The value is shared between requests: callers must treat it as read-only.
 */
export function memoizeByInputs(load, compute) {
  let last = null;
  return async (...args) => {
    const inputs = await load(...args);
    if (last && last.inputs.length === inputs.length && last.inputs.every((v, i) => v === inputs[i])) return last.value;
    const value = compute(...inputs);
    last = { inputs, value };
    return value;
  };
}

/** The signed-in user, verified with Supabase Auth at most once a minute per session cookie. */
export async function getSessionUser() {
  if (DEV && process.env.NHL_DEV_USER_EMAIL) return { id: 'dev', email: process.env.NHL_DEV_USER_EMAIL };
  const cookieStore = await cookies();
  const all = cookieStore.getAll();
  const key = all.filter((c) => AUTH_COOKIE_RE.test(c.name)).map((c) => `${c.name}=${c.value}`).join(';');
  if (!key) return null;
  const hit = sessionCache.get(key);
  if (fresh(hit, SESSION_TTL_MS)) return hit.user;
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { cookies: { getAll() { return all; }, setAll() {} } }
  );
  let user = null;
  try {
    ({ data: { user } } = await supabase.auth.getUser());
  } catch {
    user = null;
  }
  // Only successful checks are cached; a failed one is retried on the next request.
  if (user) {
    if (sessionCache.size > 50) sessionCache.clear();
    sessionCache.set(key, { user, at: Date.now() });
  }
  return user || null;
}

/** Returns { user } for an admin, or { response } to return immediately. */
export async function requireNhlAdmin() {
  const user = await getSessionUser();
  if (!user) return { response: Response.json({ error: 'not_authenticated' }, { status: 401 }) };
  if (!isNhlAdmin(user)) return { response: Response.json({ error: 'forbidden' }, { status: 403 }) };
  return { user };
}

let admin = null;
function getAdmin() {
  if (admin) return admin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase service credentials are not configured');
  admin = createClient(url, key, { auth: { persistSession: false } });
  return admin;
}

let bucketReady = false;
async function bucket() {
  if (DEV && process.env.NHL_STORE_DRIVER === 'fs') {
    const { fsBucket } = await import('./nhl-store-fs');
    return fsBucket();
  }
  const db = getAdmin();
  if (!bucketReady) {
    const { data } = await db.storage.getBucket(NHL_BUCKET);
    if (!data) {
      const { error } = await db.storage.createBucket(NHL_BUCKET, {
        public: false,
        fileSizeLimit: MAX_FILE_BYTES,
      });
      if (error && !/already exists/i.test(error.message)) throw error;
    }
    bucketReady = true;
  }
  return db.storage.from(NHL_BUCKET);
}

export function isValidRunId(id) {
  return typeof id === 'string' && RUN_ID_RE.test(id);
}

export function newRunId(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function putJson(store, path, value, { gzip = false } = {}) {
  const text = JSON.stringify(value);
  // A big file (an NFL PropFinder pull: every priced player's logs and ladders for 28 teams)
  // is stored gzipped, a tenth of the size: on 2026-10-28 and 29 the pull outgrew the bucket's
  // 15 MB limit ("The object exceeded the maximum allowed size") and the NFL board had no pull.
  // getJson reads either form back by the gzip magic bytes, whatever the path says.
  const body = gzip ? new Blob([gzipSync(Buffer.from(text))], { type: 'application/gzip' }) : new Blob([text], { type: 'application/json' });
  // cacheControl 0: these JSON files are read-modify-write; a CDN-cached copy
  // would make the next update overwrite newer data with stale data.
  const { error } = await store.upload(path, body, { upsert: true, contentType: gzip ? 'application/gzip' : 'application/json', cacheControl: '0' });
  if (error) throw error;
  return text;
}

/** Cache what was just written as a fresh copy: callers usually mutate the object
 *  readJson() gave them before writing it back, and the identity-based memos need a
 *  new object to notice the change. */
function rememberWritten(path, text) {
  invalidate(path);
  remember(path, JSON.parse(text), Date.now(), text.length);
}

/** A store key built from request input must not climb out of its folder or change the object URL: a `.` / `..`
 *  segment (plain or %2e), a backslash (read as `/`), `?`, `#` or a control character is refused before any call. */
const BAD_SEGMENT = /^(?:\.|%2e){1,2}$/i;
export function checkKey(path) {
  const badChar = (p) => /[\\?#]/.test(p) || [...p].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (typeof path !== 'string' || !path || badChar(path) || path.split('/').some((seg) => BAD_SEGMENT.test(seg))) {
    throw new Error(`bad store key: ${JSON.stringify(String(path).slice(0, 120))}`);
  }
  return path;
}

/** A download error that means "no such object" (Supabase answers 400 with statusCode '404'; the dev driver ENOENT). */
const isMissing = (e) => e?.status === 404 || String(e?.statusCode) === '404' || e?.code === 'ENOENT' || /not.?found/i.test(e?.message || '');
/** A failure worth another try: no status at all (the network), a 5xx, a timeout or a rate limit. */
const isTransient = (e) => { const st = Number(e?.status ?? e?.statusCode); return !Number.isFinite(st) || st >= 500 || st === 408 || st === 429; };
const RETRY_MS = process.env.NODE_ENV === 'test' ? [0, 0] : [200, 600];

/** Download a stored object. A missing object is `{ data: null }`; a failure that is not "missing" is retried twice
 *  and then thrown, so a read-modify-write caller never mistakes an outage for an empty file and writes over it. */
async function download(store, path) {
  for (let attempt = 0; ; attempt += 1) {
    const { data, error } = await store.download(path);
    if (!error) return { data: data || null };
    if (isMissing(error)) return { data: null };
    if (!isTransient(error)) return { data: null };
    if (attempt >= RETRY_MS.length) throw new Error(`storage read failed for ${path}: ${error.message || error}`);
    await new Promise((r) => setTimeout(r, RETRY_MS[attempt]));
  }
}

/** `onSize` hears the length of the JSON text read. */
async function getJson(store, path, onSize = () => {}) {
  const parse = (text) => { onSize(text.length); return JSON.parse(text); };
  const { data } = await download(store, path);
  if (!data) return null;
  try {
    if (typeof data.arrayBuffer !== 'function') return parse(await data.text());
    const buf = Buffer.from(await data.arrayBuffer());
    const gz = buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
    return parse((gz ? gunzipSync(buf) : buf).toString('utf8'));
  } catch (e) {
    console.error(`[nhl-store] ${path} is not readable JSON: ${e.message}`);
    return null;
  }
}

/** Saves uploaded files for the given slots into a run; returns file metadata. */
async function putInputs(store, runId, files) {
  const meta = {};
  for (const [slot, file] of Object.entries(files)) {
    if (!NHL_SLOTS.includes(slot) || !file || typeof file.arrayBuffer !== 'function') continue;
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 15 MB`);
    const path = `runs/${runId}/inputs/${slot}`;
    const { error } = await store.upload(path, file, {
      upsert: true,
      cacheControl: '0',
      contentType: file.type || XLSX_TYPE,
    });
    if (error) throw error;
    meta[slot] = { name: file.name || `${slot}.xlsx`, size: file.size, path };
  }
  return meta;
}

export async function createRun({ files, summary, results, user }) {
  const store = await bucket();
  const id = newRunId();
  const fileMeta = await putInputs(store, id, files);
  const now = new Date().toISOString();
  const manifest = {
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: user?.email || null,
    ...sanitizeSummary(summary),
    files: fileMeta,
    hasResults: false,
  };
  if (results !== undefined && results !== null) {
    await putJson(store, `runs/${id}/results.json`, results);
    manifest.hasResults = true;
  }
  const saved = await putManifest(store, id, manifest);
  runsChanged();
  return saved;
}

export async function addRunFiles(id, files) {
  const store = await bucket();
  const manifest = await getManifest(store, id);
  if (!manifest) return null;
  const fileMeta = await putInputs(store, id, files);
  // Attaching inputs changes neither the run list nor what the slate reads from a run.
  return putManifest(store, id, { ...manifest, files: { ...(manifest.files || {}), ...fileMeta }, updatedAt: new Date().toISOString() });
}

// Manifests are written only here, so the read cache stays coherent: a write
// refreshes its own entry and a delete drops it. Cached manifests are shared
// between requests: treat them as read-only.
const manifestPath = (id) => `runs/${id}/manifest.json`;

async function getManifest(store, id) {
  const path = manifestPath(id);
  const hit = recall(path);
  if (hit) return hit.value;
  const seq = writeSeq(path);
  const value = await getJson(store, path);
  // A write that landed while this read was in flight wins.
  if (value && seq === writeSeq(path)) remember(path, value);
  return value;
}

async function putManifest(store, id, manifest) {
  const text = await putJson(store, manifestPath(id), manifest);
  rememberWritten(manifestPath(id), text);
  return recall(manifestPath(id)).value;
}

/** Every run id in the bucket, newest first (listed at most once a minute). */
async function listRunIds() {
  return (await listNames('runs')).filter(isValidRunId).sort().reverse();
}

export async function listRuns(limit = 60) {
  const store = await bucket();
  const ids = (await listRunIds()).slice(0, limit);
  const manifests = await Promise.all(ids.map((id) => getManifest(store, id)));
  return manifests.filter(Boolean);
}

export async function getRun(id) {
  const store = await bucket();
  return getManifest(store, id);
}

export async function getRunResults(id) {
  const store = await bucket();
  return getJson(store, `runs/${id}/results.json`);
}

export async function getRunFile(id, slot) {
  const store = await bucket();
  const manifest = await getManifest(store, id);
  const meta = manifest?.files?.[slot];
  if (!meta) return null;
  const { data, error } = await store.download(meta.path);
  if (error || !data) return null;
  return { blob: data, name: meta.name };
}

export async function deleteRun(id) {
  const store = await bucket();
  const paths = [`runs/${id}/manifest.json`, `runs/${id}/results.json`];
  const { data } = await store.list(`runs/${id}/inputs`, { limit: 100 });
  for (const f of data || []) paths.push(`runs/${id}/inputs/${f.name}`);
  const { error } = await store.remove(paths);
  if (error) throw error;
  invalidate(manifestPath(id));
  runsChanged();
  return true;
}

function clip(s, n) {
  return typeof s === 'string' ? s.slice(0, n) : null;
}

export function sanitizeSummary(summary) {
  const s = summary && typeof summary === 'object' ? summary : {};
  const num = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    label: clip(s.label, 120),
    autoKey: clip(s.autoKey, 200),
    source: clip(s.source, 20),
    slateDate: clip(s.slateDate, 20),
    games: Array.isArray(s.games)
      ? s.games.slice(0, 24).map((g) => ({
          label: clip(g?.label, 80),
          home: clip(g?.home, 40),
          away: clip(g?.away, 40),
        }))
      : [],
    playerCount: num(s.playerCount),
    topPicks: Array.isArray(s.topPicks)
      ? s.topPicks.slice(0, 8).map((p) => ({
          name: clip(p?.name, 60),
          team: clip(p?.team, 40),
          market: clip(p?.market, 30),
          prob: num(p?.prob),
        }))
      : [],
  };
}

// ── Generic helpers used by the data automation (lib/nhl-data) ─────────────
// Values from readJson() are shared between requests and with the identity-based
// memos (loadPlayers, loadRows, …): read-modify-write callers get a fresh copy
// cached on write, but should not otherwise mutate what they are handed.
// `keep: false` leaves the value out of the cache (a cached copy still answers): for a big file read once and cut down, a past
// night's pull above all.
export async function readJson(path, { fresh: skipCache = false, keep = true } = {}) {
  checkKey(path);
  // `fresh` reads past the cache (a file another module instance or process writes while
  // this one watches it, such as an OCR job's progress) and still remembers what it read.
  const hit = skipCache ? null : recall(path);
  if (hit) return hit.value;
  // Requests that arrive together (the picks, the shuffle and the status of one tab) read the
  // same files: the second joins the first's download and gets the same object back.
  if (!skipCache && inflight.has(path)) return inflight.get(path);
  const read = (async () => {
    const seq = writeSeq(path);
    let size = 0;
    const value = await getJson(await bucket(), path, (n) => { size = n; });
    // A write that landed while this read was in flight wins. Misses are cached
    // too (a missing file is a common, cheap answer), but briefly.
    if (keep && seq === writeSeq(path)) remember(path, value, value === null ? Date.now() - JSON_TTL_MS + 30 * 1000 : Date.now(), size);
    return value;
  })();
  if (!skipCache) {
    inflight.set(path, read);
    const done = () => { if (inflight.get(path) === read) inflight.delete(path); };
    read.then(done, done);
  }
  return read;
}

/** `gzip: true` stores the file compressed (a pull past the bucket's file limit); readJson reads it back as JSON. */
export async function writeJson(path, value, { gzip = false } = {}) {
  checkKey(path);
  invalidate(path);
  const text = await putJson(await bucket(), path, value, { gzip });
  // A gzipped file is a big one (an NBA / NFL pull, a team's extra logs): parsing the written text back for the cache held
  // a second full copy beside the caller's at the pull's peak, and kept it after. The next reader downloads it once.
  // Invalidated again all the same: a read during the upload got the old file and remembered it, and the board then showed
  // the pull before for ten minutes (2026-12-27).
  if (gzip) { invalidate(path); return; }
  rememberWritten(path, text);
}

export async function writeBlob(path, blob, contentType) {
  checkKey(path);
  invalidate(path);
  const store = await bucket();
  const { error } = await store.upload(path, blob, { upsert: true, contentType: contentType || 'application/octet-stream', cacheControl: '0' });
  if (error) throw error;
}

/** Small files (logos, headshots) are kept in memory within a byte budget, least recently used
 *  dropped first; bigger ones stream through. */
export async function readBlob(path, { cache = false } = {}) {
  checkKey(path);
  const hit = cache ? blobCache.get(path) : null;
  if (fresh(hit, BLOB_TTL_MS)) {
    blobCache.delete(path);
    blobCache.set(path, hit);
    return hit.blob;
  }
  const store = await bucket();
  const { data } = await download(store, path);
  if (!data) return null;
  if (cache && data.size <= BLOB_ENTRY_MAX) {
    dropBlob(path);
    while (blobCache.size && blobBytes + data.size > BLOB_BUDGET_BYTES) dropBlob(blobCache.keys().next().value);
    blobCache.set(path, { blob: data, at: Date.now() });
    blobBytes += data.size;
  }
  return data;
}

/** What the blob cache holds (tests, the setup page). */
export function blobCacheStats() {
  return { entries: blobCache.size, bytes: blobBytes };
}

/** File names directly under `prefix` (listed at most once a minute; writes through this module refresh it). */
const LIST_PAGE = 1000;
export async function listNames(prefix) {
  checkKey(prefix);
  const hit = listCache.get(prefix);
  if (fresh(hit, LIST_TTL_MS)) return hit.names;
  const store = await bucket();
  const seq = writeSeq(prefix);
  // Storage lists a folder 1,000 names at a time: page through it, or past 1,000 runs (or stored dates) the rest
  // are never seen. A driver that ignores the offset (the dev fs driver, the tests' fakes) returns everything at
  // once, so a page that adds no new name ends the walk too.
  const names = [];
  const seen = new Set();
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await store.list(prefix, { limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw error;
    let added = 0;
    for (const e of data || []) if (!seen.has(e.name)) { seen.add(e.name); names.push(e.name); added += 1; }
    if ((data || []).length < LIST_PAGE || !added) break;
  }
  // Only keep it if nothing under the prefix changed while the listing was in flight.
  if (seq === writeSeq(prefix)) listCache.set(prefix, { names, at: Date.now() });
  return names;
}
