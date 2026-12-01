// The NHL parlay builder, pure (Vincent, 2026-12-01: "help me control the number of parlays and avoid
// duplicates"). The legs are the shuffle's survivors: every skater clearing the shots bar and the goals bar at
// their floors, each leg his chance at that height. The builder makes the parlays one at a time, each the highest
// joint chance (the legs' chances multiplied) that keeps the rules against the parlays already made:
//   - one leg per skater in a parlay (his shots and his goals move together);
//   - at most `maxPerGame` legs from one game (legs in a game move together too: the product reads them as apart);
//   - at most `maxShared` skaters in common between any two parlays: never the same parlay twice, and with
//     `maxShared` under `size - 1` never two that differ by a single leg;
//   - at most `maxUses` parlays per skater, so one bad night cannot sink the whole card.
// Parlays already placed (`placed`, kept per slate date on the device) count as made: they take their share of
// every skater's uses and of the overlap, so a rebuild after the bar moves never hands back a ticket already on.
// Greedy and deterministic: building 10 gives the first 5 of building 5, so `room` (how many the rules allow, up
// to PARLAY_CAP) and any smaller count come out of one run. Nothing here changes a number on the board.
import { fairOdds } from './picks-pure';

export const PARLAY_CAP = 50;            // the most parlays a slate is built to
export const PARLAY_SIZES = [2, 3, 4, 5, 6];
export const PARLAY_DEFAULTS = { count: 5, size: 3, maxShared: 1, maxUses: 2, maxPerGame: 1 };
export const NODE_BUDGET = 40000;        // search steps a parlay may take before the best found so far stands

const r3 = (v) => Math.round(v * 1000) / 1000;
const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** The rules made whole and in range: a count from 1, legs 2–6, shared under the size, uses and per-game from 1. */
export function parlayRules(r = {}) {
  const size = clampInt(r.size, PARLAY_SIZES[0], PARLAY_SIZES[PARLAY_SIZES.length - 1], PARLAY_DEFAULTS.size);
  return {
    count: clampInt(r.count, 1, PARLAY_CAP, PARLAY_DEFAULTS.count),
    size,
    maxShared: clampInt(r.maxShared, 0, size - 1, Math.min(PARLAY_DEFAULTS.maxShared, size - 1)),
    maxUses: clampInt(r.maxUses, 1, PARLAY_CAP, PARLAY_DEFAULTS.maxUses),
    maxPerGame: clampInt(r.maxPerGame, 1, size, PARLAY_DEFAULTS.maxPerGame),
  };
}

/** A leg's key: the skater, the market and the height ("8478402|sog|3"). */
export const legKey = (l) => `${l.player}|${l.market}|${l.height}`;
/** A parlay's key: its legs' keys in order, so the same legs in any order are the same parlay. */
export const parlayKey = (legs) => legs.map(legKey).sort().join(',');

/** A leg off a shuffle survivor ({ row, read }): who, which game, the market and height, his chance and its price. */
export function legOf({ row, read }, market) {
  return {
    player: row.id, name: row.name, team: row.team, opp: row.opp, venue: row.venue, pos: row.pos, line: row.line || null,
    game: row.game ?? `${[row.team, row.opp].sort().join('-')}`, start: row.start || null,
    market, height: read.height, p: read.p, fair: read.fair,
  };
}

/** The pool: every leg with a chance, one per skater, market and height, the likeliest first (ties by name, then key). */
export function poolOf(legs) {
  const seen = new Set();
  const out = [];
  for (const l of legs) {
    if (!(l?.p > 0) || l.player == null) continue;
    const k = legKey(l);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(l);
  }
  return out.sort((a, b) => b.p - a.p || String(a.name).localeCompare(String(b.name)) || legKey(a).localeCompare(legKey(b)));
}

/** A parlay off its legs: the joint chance (the legs' chances multiplied, as if apart) and its break-even price. */
export function parlayOf(legs) {
  const p = legs.reduce((a, l) => a * l.p, 1);
  return { key: parlayKey(legs), legs, p: r3(p), fair: fairOdds(p) };
}

/**
 * The best parlay the rules still allow against `made` (each { players: Set }), `uses` (player → parlays he is in):
 * branch and bound over the pool, likeliest first, the bound the next legs' chances in order. null when none fits.
 */
function bestParlay(pool, rules, made, uses, taken) {
  const { size, maxShared, maxUses, maxPerGame } = rules;
  const n = pool.length;
  const logs = pool.map((l) => Math.log(l.p));
  const pre = [0]; for (let i = 0; i < n; i++) pre.push(pre[i] + logs[i]);
  let best = null; let bestScore = -Infinity; let nodes = 0;
  const picked = []; const players = new Set(); const games = new Map();
  const shared = made.map(() => 0);
  const dfs = (start, score) => {
    if (picked.length === size) {
      if (score > bestScore && !taken.has(parlayKey(picked))) { bestScore = score; best = picked.slice(); }
      return;
    }
    const need = size - picked.length;
    for (let i = start; i <= n - need; i++) {
      if (++nodes > NODE_BUDGET) return;
      if (score + pre[i + need] - pre[i] <= bestScore) return;   // the likeliest legs left cannot beat the best found
      const l = pool[i];
      if (players.has(l.player) || (uses.get(l.player) || 0) >= maxUses || (games.get(l.game) || 0) >= maxPerGame) continue;
      let over = false;
      for (let j = 0; j < made.length; j++) if (made[j].players.has(l.player) && shared[j] + 1 > maxShared) { over = true; break; }
      if (over) continue;
      for (let j = 0; j < made.length; j++) if (made[j].players.has(l.player)) shared[j]++;
      picked.push(l); players.add(l.player); games.set(l.game, (games.get(l.game) || 0) + 1);
      dfs(i + 1, score + logs[i]);
      picked.pop(); players.delete(l.player); games.set(l.game, games.get(l.game) - 1);
      for (let j = 0; j < made.length; j++) if (made[j].players.has(l.player)) shared[j]--;
      if (nodes > NODE_BUDGET) return;
    }
  };
  dfs(0, 0);
  return best ? { legs: best, capped: nodes > NODE_BUDGET } : (nodes > NODE_BUDGET ? { legs: null, capped: true } : null);
}

/**
 * The parlays for a slate. `legs` the pool (legOf rows; poolOf dedupes and orders them), `rules` (parlayRules),
 * `placed` the parlays already on ({ legs } each, kept per date). Returns:
 *   placed    the placed parlays as parlays (graded the same way), first;
 *   built     the new parlays, best first, up to `count` less the placed ones;
 *   room      how many new parlays the rules allow in all (to PARLAY_CAP less the placed), so the head can say
 *             "room for 12" and the count can be set inside it;
 *   uses      [{ player, name, n }] every skater's parlays across placed and built, the most first;
 *   capped    true when a search ran out of steps (the parlay it gave is the best found, not proven the best).
 */
export function buildParlays(legs, rules = {}, placed = []) {
  const r = parlayRules(rules);
  const pool = poolOf(legs);
  const made = []; const uses = new Map(); const taken = new Set(); const names = new Map();
  const add = (ls) => {
    const players = new Set(ls.map((l) => l.player));
    made.push({ players });
    taken.add(parlayKey(ls));
    for (const l of ls) { uses.set(l.player, (uses.get(l.player) || 0) + 1); names.set(l.player, l.name); }
  };
  const placedOut = [];
  for (const p of placed || []) {
    if (!p?.legs?.length) continue;
    add(p.legs);
    placedOut.push({ ...parlayOf(p.legs), placedAt: p.placedAt || null });
  }
  const all = [];
  let capped = false;
  const want = Math.max(0, PARLAY_CAP - placedOut.length);
  while (all.length < want && pool.length >= r.size) {
    const found = bestParlay(pool, r, made, uses, taken);
    if (found?.capped) capped = true;
    if (!found?.legs) break;
    add(found.legs);
    all.push(parlayOf(found.legs));
  }
  const built = all.slice(0, Math.max(0, r.count - placedOut.length));
  // Uses over what is shown: the placed and the built (not the rest of the room).
  const shownUses = new Map();
  for (const p of [...placedOut, ...built]) for (const l of p.legs) shownUses.set(l.player, (shownUses.get(l.player) || 0) + 1);
  const usesOut = [...shownUses].map(([player, n]) => ({ player, name: names.get(player), n })).sort((a, b) => b.n - a.n || String(a.name).localeCompare(String(b.name)));
  return { rules: r, pool: pool.length, placed: placedOut, built, room: all.length, uses: usesOut, capped };
}

/** How many skaters two parlays share. */
export function sharedPlayers(a, b) {
  const s = new Set(a.legs.map((l) => l.player));
  return b.legs.filter((l) => s.has(l.player)).length;
}

/** The parlays expected to land: the sum of their joint chances (true whatever the legs share). */
export const expectedHits = (parlays) => r3(parlays.reduce((a, p) => a + (p.p || 0), 0));

/**
 * A leg graded off the slate's rows (`actualOf(player)` → his box-score { sog, g }, null for a skater who did not
 * play, undefined before the final): true / false, null when not graded (not final, or he did not dress).
 */
export function legHit(leg, actualOf) {
  const a = actualOf(leg.player);
  if (a == null) return null;
  return (a[leg.market] ?? 0) >= leg.height;
}

/** A parlay graded: false at the first missed leg, true when every leg landed, null while any is open. */
export function parlayHit(parlay, actualOf) {
  let open = false;
  for (const l of parlay.legs) {
    const h = legHit(l, actualOf);
    if (h === false) return false;
    if (h == null) open = true;
  }
  return open ? null : true;
}

/** The ticket as text, for the book's slip: "Matthews 3+ SOG · Marner 1+ G". */
export function parlayText(parlay) {
  return parlay.legs.map((l) => `${l.name} ${l.height}+ ${l.market === 'sog' ? 'SOG' : 'G'}`).join(' · ');
}

/** What a placed parlay keeps on the device: the legs as they read when it was placed, and when. */
export function placedOf(parlay, at = new Date().toISOString()) {
  return { key: parlay.key, legs: parlay.legs.map(({ player, name, team, opp, venue, pos, line, game, start, market, height, p, fair }) => ({ player, name, team, opp, venue, pos, line, game, start, market, height, p, fair })), placedAt: at };
}
