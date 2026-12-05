// The NBA experiments' pre-game log and its grading (lib/model-flags.js; Vincent, 2026-12-05: "run both versions in
// parallel for two weeks, logging predictions before games and comparing with actual results … projection error,
// probability calibration / Brier scores, and changes to selected picks — not just win rate").
//
// The board carries both reads of each experiment (board.js `experiments`): `minutes.x` on a side player (the minutes
// tonight with the out players' minutes handed over in full and at half, and the thin gate on each) and `ranges.pra.x`
// (PRA's own centre and main-rung chance against the centre from the final points + rebounds + assists, with the edge pick
// each would make). The log keeps those reads per game as they stood before the tip: a game takes the newest board's rows
// until it starts and is never written after (lib/nba/store.js logExperiments). The grading reads the log against the
// stored box scores. Pure.
import { MIN_MINUTES } from './value';

export const LOG_VERSION = 1;

/** Probability buckets for the calibration tables (the picks scorecard's). */
export const BUCKETS = [
  { key: 'b0', label: 'under 20%', lo: 0, hi: 0.2 },
  { key: 'b20', label: '20–30%', lo: 0.2, hi: 0.3 },
  { key: 'b30', label: '30–40%', lo: 0.3, hi: 0.4 },
  { key: 'b40', label: '40–50%', lo: 0.4, hi: 0.5 },
  { key: 'b50', label: '50–60%', lo: 0.5, hi: 0.6 },
  { key: 'b60', label: '60–70%', lo: 0.6, hi: 0.7 },
  { key: 'b70', label: '70–80%', lo: 0.7, hi: 0.8 },
  { key: 'b80', label: '80% and up', lo: 0.8, hi: 1.01 },
];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, d = 3) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(d));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const dec = (odds) => (odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds);

/** A game has started: final, ESPN past its pre-game state, or its tip time passed. */
export function started(g, now = Date.now()) {
  if (!g) return false;
  if (g.final) return true;
  if (g.state && g.state !== 'pre') return true;
  const t = g.date ? Date.parse(g.date) : NaN;
  return Number.isFinite(t) && t <= now;
}

const slimPra = (r) => (r ? { exp: r.exp ?? null, sd: r.sd ?? null, line: r.line ?? null, p: r.p ?? null, raw: r.raw ?? null, own: r.own ?? null, odds: r.odds ?? null, underOdds: r.underOdds ?? null, pick: r.pick || null } : null);

/** One board game's rows: every active side player carrying an experiment's read. */
export function experimentRowsOf(game) {
  const rows = [];
  for (const team of [game?.away, game?.home]) {
    const side = game?.sides?.[team];
    for (const p of side?.players || []) {
      if (p.out || p.idle) continue;
      const mx = p.minutes?.x || null;
      const px = p.ranges?.pra?.x || null;
      if (!mx && !px) continue;
      rows.push({
        key: p.key, player: p.player, team,
        ...(mx ? { min: { model: mx.model.tonight, half: mx.half.tonight, vacModel: mx.model.vacated, vacHalf: mx.half.vacated, thinModel: !!mx.model.thin, thinHalf: !!mx.half.thin, lineup: !!p.minutes?.lineup } } : {}),
        ...(px ? { pra: { from: px.from || null, model: slimPra(px.model), parts: slimPra(px.parts) } } : {}),
      });
    }
  }
  return rows;
}

/**
 * The night's log with a board read into it: a game not yet started takes the board's rows (the newest read before the
 * tip wins); a started game keeps the rows logged before it, and one never logged before its tip stays out (a read after
 * the tip is not a prediction). Returns { log, logged, frozen, late }.
 */
export function mergeLog(prev, board, { now = Date.now(), modes = null, pullAt = null } = {}) {
  const at = new Date(now).toISOString();
  const log = { version: LOG_VERSION, date: board?.date || prev?.date || null, updatedAt: at, games: { ...(prev?.version === LOG_VERSION ? prev.games || {} : {}) } };
  let logged = 0; let frozen = 0; let late = 0;
  for (const g of board?.games || []) {
    if (started(g, now)) { if (log.games[g.id]) frozen++; else late++; continue; }
    const rows = experimentRowsOf(g);
    if (!rows.length) continue;
    log.games[g.id] = { at, pullAt, start: g.date || null, away: g.away, home: g.home, modes, rows };
    logged++;
  }
  return { log, logged, frozen, late };
}

/** The scores of a list of { p, hit }: n, said, hit, Brier, log loss. */
function score(list) {
  if (!list.length) return { n: 0, avg: null, hit: null, brier: null, logLoss: null };
  const c = (p) => Math.min(0.999, Math.max(0.001, p));
  return {
    n: list.length,
    avg: round(mean(list.map((x) => x.p))),
    hit: round(mean(list.map((x) => x.hit))),
    brier: round(mean(list.map((x) => (x.p - x.hit) ** 2)), 4),
    logLoss: round(mean(list.map((x) => -(x.hit ? Math.log(c(x.p)) : Math.log(1 - c(x.p))))), 4),
  };
}

/** The error of a figure against the actual over pairs { v, a }: n, MAE, bias, RMSE, average said and done. */
function errors(pairs) {
  if (!pairs.length) return { n: 0, mae: null, bias: null, rmse: null, avg: null, actual: null };
  return {
    n: pairs.length,
    mae: round(mean(pairs.map((x) => Math.abs(x.v - x.a))), 2),
    bias: round(mean(pairs.map((x) => x.v - x.a)), 2),
    rmse: round(Math.sqrt(mean(pairs.map((x) => (x.v - x.a) ** 2))), 2),
    avg: round(mean(pairs.map((x) => x.v)), 2),
    actual: round(mean(pairs.map((x) => x.a)), 2),
  };
}

/** Edge picks graded at their price: n, hits, hit rate, the flat-stake return a unit. */
function picks(list) {
  const done = list.filter((x) => x.hit != null);
  if (!done.length) return { n: 0, hits: 0, hit: null, roi: null };
  const ret = done.map((x) => (x.hit ? dec(x.odds) - 1 : -1));
  return { n: done.length, hits: done.filter((x) => x.hit).length, hit: round(mean(done.map((x) => x.hit))), roi: round(mean(ret)) };
}

/** How a pick settles on the actual PRA: 1, 0, or null for a push. */
const settle = (pick, line, actual) => (actual === line ? null : (pick.side === 'over') === (actual > line) ? 1 : 0);

/**
 * The log graded: `entries` are [{ date, game, row, line }] — a logged row with his box-score line (null when he did not
 * play: a late scratch is graded by neither read). Minutes: each read's error on the minutes he played, on every row and
 * on the rows the halving moved; the thin gate (under MIN_MINUTES) as each read set it against the minutes he played.
 * PRA: each centre's error, the main rung's chance as printed (`p`), as the board states it before its calibration
 * (`raw` where it differs) and as the edge reads it (`own`) — Brier, log loss and buckets —, and the edge picks each makes,
 * graded at their price, with the picks that change between the two.
 */
export function gradeExperiments(entries) {
  const rows = (entries || []).filter((e) => e?.row && e.line && e.line.played !== false && isNum(e.line.min) && e.line.min > 0);
  const minRows = rows.filter((e) => isNum(e.row.min?.model) && isNum(e.row.min?.half));
  const minPairs = (list, k) => list.map((e) => ({ v: e.row.min[k], a: e.line.min }));
  const moved = minRows.filter((e) => e.row.min.model !== e.row.min.half);
  const thinOf = (k) => {
    const flagged = minRows.filter((e) => e.row.min[k]);
    const short = minRows.filter((e) => e.line.min < MIN_MINUTES);
    return { flagged: flagged.length, flaggedShort: flagged.filter((e) => e.line.min < MIN_MINUTES).length, short: short.length, missed: short.filter((e) => !e.row.min[k]).length };
  };
  const thinChanged = minRows.filter((e) => e.row.min.thinModel !== e.row.min.thinHalf);
  const minutes = {
    n: minRows.length,
    model: errors(minPairs(minRows, 'model')),
    half: errors(minPairs(minRows, 'half')),
    moved: { n: moved.length, model: errors(minPairs(moved, 'model')), half: errors(minPairs(moved, 'half')) },
    thin: {
      minMinutes: MIN_MINUTES,
      model: thinOf('thinModel'),
      half: thinOf('thinHalf'),
      changed: thinChanged.length,
      changedShort: thinChanged.filter((e) => e.line.min < MIN_MINUTES).length,
    },
  };

  const praRows = rows.filter((e) => isNum(e.row.pra?.model?.exp) && isNum(e.row.pra?.parts?.exp) && isNum(e.line.pra ?? (isNum(e.line.pts) && isNum(e.line.reb) && isNum(e.line.ast) ? e.line.pts + e.line.reb + e.line.ast : null)));
  const praOf = (e) => e.line.pra ?? e.line.pts + e.line.reb + e.line.ast;
  const praPairs = (list, k) => list.map((e) => ({ v: e.row.pra[k].exp, a: praOf(e) }));
  const praMoved = praRows.filter((e) => Math.abs(e.row.pra.model.exp - e.row.pra.parts.exp) >= 0.05);
  const lined = praRows.filter((e) => isNum(e.row.pra.model.line) && e.row.pra.model.line === e.row.pra.parts.line);
  const probs = (k, field) => lined.filter((e) => isNum(e.row.pra[k][field] ?? (field === 'raw' ? e.row.pra[k].p : null))).map((e) => ({ p: e.row.pra[k][field] ?? e.row.pra[k].p, hit: praOf(e) > e.row.pra[k].line ? 1 : 0 }));
  const chance = (k) => {
    const printed = probs(k, 'p');
    return {
      printed: score(printed), stated: score(probs(k, 'raw')), own: score(probs(k, 'own')),
      buckets: BUCKETS.map((b) => ({ key: b.key, label: b.label, ...score(printed.filter((x) => x.p >= b.lo && x.p < b.hi)) })),
    };
  };
  const pickList = (k) => lined.filter((e) => e.row.pra[k].pick).map((e) => {
    const pk = e.row.pra[k].pick; const odds = pk.side === 'over' ? e.row.pra[k].odds : e.row.pra[k].underOdds;
    return { odds, hit: isNum(odds) ? settle(pk, e.row.pra[k].line, praOf(e)) : null };
  });
  const sideOf = (e, k) => e.row.pra[k].pick?.side || null;
  const changed = lined.filter((e) => sideOf(e, 'model') !== sideOf(e, 'parts'));
  const pra = {
    n: praRows.length,
    model: errors(praPairs(praRows, 'model')),
    parts: errors(praPairs(praRows, 'parts')),
    moved: { n: praMoved.length, model: errors(praPairs(praMoved, 'model')), parts: errors(praPairs(praMoved, 'parts')) },
    lined: lined.length,
    chance: { model: chance('model'), parts: chance('parts') },
    picks: {
      model: picks(pickList('model')), parts: picks(pickList('parts')),
      changed: changed.length,
      added: changed.filter((e) => !sideOf(e, 'model')).length,
      dropped: changed.filter((e) => !sideOf(e, 'parts')).length,
      flipped: changed.filter((e) => sideOf(e, 'model') && sideOf(e, 'parts')).length,
    },
  };

  const byDate = {};
  for (const e of rows) (byDate[e.date] ||= []).push(e);
  const nights = Object.keys(byDate).sort().map((date) => {
    const list = byDate[date];
    const m = list.filter((e) => isNum(e.row.min?.model) && isNum(e.row.min?.half));
    const p = list.filter((e) => praRows.includes(e));
    return {
      date, games: new Set(list.map((e) => e.game)).size, rows: list.length,
      minMaeModel: errors(minPairs(m, 'model')).mae, minMaeHalf: errors(minPairs(m, 'half')).mae,
      praMaeModel: errors(praPairs(p, 'model')).mae, praMaeParts: errors(praPairs(p, 'parts')).mae,
    };
  });
  return { rows: rows.length, nights: nights.length, games: new Set(rows.map((e) => `${e.date}|${e.game}`)).size, minutes, pra, byDate: nights };
}
