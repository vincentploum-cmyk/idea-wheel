// Who gains when a teammate is out tonight (Vincent, 2026-11-23: "I don't see the badge. I need a separate view with all
// players that have an advantage bc another player is out"): for every player out tonight, every active teammate's season
// with and without him — the player card's "With and without each teammate" figures (lib/picks/injuries.js
// teammateSplits: the games they shared, the games the out player sat), one row per pair, read from the same PropFinder
// logs. Pure: the board builds the list (`board.outBoosts`), the NBA's Teammates out tab draws it, and each player's
// biggest row becomes the chip's badge (`woSplit`).
import { gamesPlayed, seasonRows, shortNames, teamGamesOf, teamRows } from './injuries';

export const OUT_BOOST = { minWith: 3, big: { games: 2, min: 4, pts: 4 } };
/**
 * How far a stat's average must move without a teammate (2+ games) for that stat's badge (Vincent, 2026-12-23, of Towns without
 * Shamet, +3.9 rebounds and no badge on the Rebounds list): twice the move the card tints; minutes or points badge every list.
 */
export const STAT_BIG = { pts: 4, reb: 2, ast: 2, tpm: 1, pra: 6 };
const STATS = ['min', 'pts', 'reb', 'ast', 'tpm', 'pra'];
const r1 = (v) => Math.round(v * 10) / 10;
const valOf = (g, k) => {
  if (k === 'pra') { const p = Number(g?.pts); const r = Number(g?.reb); const a = Number(g?.ast); return [p, r, a].every(Number.isFinite) ? p + r + a : null; }
  const v = Number(g?.[k]); return g?.[k] == null || !Number.isFinite(v) ? null : v;
};
const avg = (list, k) => { const v = list.map((g) => valOf(g, k)).filter((x) => x != null); return v.length ? r1(v.reduce((s, x) => s + x, 0) / v.length) : null; };

/**
 * The out players' names for the badge and the card's tiles, in plain letters (the report spells "Diabate", the pull "Diabaté"):
 * the surname, the initial with it where two share it, the whole name where the initial is shared too (OKC's Jalen and Jaylin Williams).
 */
export function outLabels(list) {
  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const names = shortNames(list.map((x) => ({ ...x, name: plain(x.name) })));
  return names.map((n, i) => (names.filter((x) => x === n).length > 1 ? plain(list[i].name) : n));
}

/** One pair: the player's season with and without the out teammate, null when they shared under `minWith` games or he never played without him. */
export function boostOf(playerPf, outPf, season, { minWith = OUT_BOOST.minWith } = {}) {
  if (!playerPf?.games?.length || !outPf?.games?.length) return null;
  const played = gamesPlayed(outPf);
  if (!played.size) return null;
  const games = playerPf.games.filter((g) => g?.gameId != null && g.season === season && (g.type === 'REG' || !g.type) && (g.min == null || g.min > 0));
  const withG = games.filter((g) => played.has(String(g.gameId)));
  const without = games.filter((g) => !played.has(String(g.gameId)));
  if (withG.length < minWith || !without.length) return null;
  const stats = {};
  for (const k of STATS) { const w = avg(withG, k); const wo = avg(without, k); if (w != null && wo != null) stats[k] = { with: w, without: wo, gap: r1(wo - w) }; }
  if (!stats.min && !stats.pts) return null;
  return { gpWith: withG.length, gpWithout: without.length, stats };
}

/** Whether a pair is worth the badge: 2+ games without and a move of 4+ minutes or 4+ points either way. */
export const isBig = (b, big = OUT_BOOST.big) => !!b && b.gpWithout >= big.games && (Math.abs(b.stats.min?.gap ?? 0) >= big.min || Math.abs(b.stats.pts?.gap ?? 0) >= big.pts);

/** A team's pulled players with their logs cut to this season's games for this team (`teamRows`): what every with / without figure reads. */
export function teamSeason(pfPlayers, team, season) {
  const pulled = (pfPlayers || []).filter((p) => p.team === team);
  const teamGames = teamGamesOf(pulled);
  return pulled.map((p) => ({ ...p, games: seasonRows(teamRows(p, teamGames), season) }));
}

/**
 * The slate's list from the built games (each side's `out` and active `players`) and the pull's players (their logs):
 * [{ game, team, opp, key, player, pos, espnId, out: { key, name, pos, status, detail }, gpWith, gpWithout, stats, big,
 * proj: { pts | reb | ast | pra: { exp, line } } }], the biggest minutes gain first. Each side player with a big pair
 * gets `woSplit` (the biggest by minutes moved) for the chip.
 */
export function outBoostsOf(games, pfPlayers, season) {
  const rows = [];
  for (const g of games || []) {
    for (const side of Object.values(g.sides || {})) {
      if (!side?.team) continue;
      const outs = (side.out || []).filter((o) => o?.key);
      if (!outs.length) continue;
      const named = outLabels(outs); const labels = new Map(outs.map((o, i) => [o.key, named[i]]));
      const byKey = new Map(teamSeason(pfPlayers, side.team, season).map((p) => [p.key, p]));
      for (const p of side.players || []) {
        if (p.out || p.idle) continue;
        const ppf = byKey.get(p.key);
        let best = null; const by = {};
        for (const o of outs) {
          if (o.key === p.key) continue;
          const opf = byKey.get(o.key);
          const b = boostOf(ppf, opf, season);
          if (!b) continue;
          const proj = {}; for (const k of ['pts', 'reb', 'ast', 'pra']) if (p.ranges?.[k]) proj[k] = { exp: p.ranges[k].exp ?? null, line: p.ranges[k].line ?? null };
          const row = { game: g.id, team: side.team, opp: side.opp, key: p.key, player: p.player, pos: p.pos || null, espnId: p.espnId || null, out: { key: o.key, name: o.name, pos: o.pos || null, status: o.status || null, detail: o.detail || null }, ...b, big: isBig(b), proj };
          rows.push(row);
          for (const [k, min] of Object.entries(STAT_BIG)) {
            const gap = Math.abs(row.stats[k]?.gap ?? 0);
            if (row.gpWithout >= OUT_BOOST.big.games && gap >= min && gap > Math.abs(by[k]?.stats[k].gap ?? 0)) by[k] = row;
          }
          if (row.big && (!best || Math.abs(row.stats.min?.gap ?? 0) > Math.abs(best.stats.min?.gap ?? 0))) best = row;
        }
        const splitOf = (row, stat) => ({ key: row.out.key, names: [labels.get(row.out.key)], gpWith: row.gpWith, gpWithout: row.gpWithout, stats: row.stats, big: true, ...(stat ? { stat } : {}) });
        p.woSplit = best ? splitOf(best) : null;
        // The stat's own badge: the teammate whose absence moved it most.
        p.woBy = Object.fromEntries(Object.entries(by).map(([k, row]) => [k, splitOf(row, k)]));
      }
    }
  }
  return rows.sort((a, b) => (b.stats.min?.gap ?? -99) - (a.stats.min?.gap ?? -99) || (b.stats.pts?.gap ?? -99) - (a.stats.pts?.gap ?? -99));
}

/**
 * The player card's tiles without each teammate out tonight (Vincent, 2026-12-23, of the card's "Without Melton" line: "whenever
 * that text comes, I need to have a separate tab"): [{ key, name, label, gameIds, gpWith, gpWithout, stats, big }], one a teammate with a pair (`boostOf`), the
 * chip's and the line's pick first (`isBig`, then the minutes moved). `roster`: his team's players cut by `teamSeason`.
 */
export function outTiles(roster, key, isOutOf, season) {
  const me = (roster || []).find((p) => p.key === key);
  if (!me) return [];
  const list = roster.filter((p) => p.key !== key && isOutOf(p)).map((p) => ({ p, b: boostOf(me, p, season) })).filter((x) => x.b);
  const move = (x) => Math.abs(x.b.stats.min?.gap ?? 0);
  list.sort((x, y) => Number(isBig(y.b)) - Number(isBig(x.b)) || move(y) - move(x));
  // Named among all the team's out players, as the badge is.
  const outs = roster.filter(isOutOf); const named = outLabels(outs); const labels = new Map(outs.map((p, i) => [p.key, named[i]]));
  return list.map(({ p, b }) => { const played = gamesPlayed(p); return { key: p.key, name: p.name, label: labels.get(p.key), gpWith: b.gpWith, gpWithout: b.gpWithout, stats: b.stats, big: isBig(b), gameIds: me.games.map((g) => String(g.gameId)).filter((id) => !played.has(id)) }; });
}

/** How many games a group of teammates must have sat together for the card's group tile. */
export const GROUP_MIN = 2;
/**
 * The largest group of the teammates out tonight (`tiles`, `outTiles`' list) who sat the same GROUP_MIN+ of his games, as one more
 * tile ("w/o Wagner + Richardson"; Vincent, 2026-12-23: "Why are we not combining them if they are all out?"), for a card whose
 * combined tile has no game: da Silva never played without Wagner, Richardson and Bitadze at once. Two groups of one size: the
 * more games, then the tiles' order. `stats`: those games against the rest of his season. Null when no two sat together enough.
 */
export function outGroup(roster, key, tiles, season) {
  const me = (roster || []).find((p) => p.key === key);
  const list = (tiles || []).slice(0, 12);
  if (!me || list.length < 2) return null;
  const sets = list.map((t) => new Set(t.gameIds));
  let best = null;
  for (let mask = 1; mask < 2 ** list.length; mask++) {
    const at = list.map((_, i) => i).filter((i) => mask & (2 ** i));
    if (at.length < 2 || (best && at.length < best.at.length)) continue;
    const ids = list[at[0]].gameIds.filter((id) => at.every((i) => sets[i].has(id)));
    if (ids.length >= GROUP_MIN && (!best || at.length > best.at.length || ids.length > best.ids.length)) best = { at, ids };
  }
  if (!best) return null;
  const gone = new Set(best.ids);
  const b = boostOf(me, { games: me.games.filter((g) => !gone.has(String(g.gameId))) }, season);
  if (!b) return null;
  const who = best.at.map((i) => list[i]);
  return { key: who.map((t) => t.key).join('+'), name: who.map((t) => t.name).join(' + '), label: who.map((t) => t.label).join(' + '), group: who.map((t) => t.key), ...b, big: isBig(b), gameIds: best.ids };
}

/**
 * A team's season without each of its players, whoever is out tonight (the NBA's Without a player tab; Vincent, 2026-12-23):
 * [{ key, name, pos, espnId, min, played, missed: [{ gameId, date, opp }], rows: [{ key, player, pos, team, gpWith, gpWithout,
 * stats, big }] }], the most minutes first. `rows` are `boostOf`'s pairs. Every log is cut to the games for this team first
 * (`teamRows`), so a traded player's games for his old club are nobody's games "without" the pick. `missed` are the team's
 * games this season he did not play, the ones before he joined included, newest first.
 */
export function teamWithout(pfPlayers, team, season) {
  const roster = teamSeason(pfPlayers, team, season).filter((p) => p.games.length);
  const all = new Map();
  for (const p of roster) for (const g of p.games) if (!all.has(String(g.gameId))) all.set(String(g.gameId), { gameId: String(g.gameId), date: g.date || null, opp: g.opp || null });
  return roster.map((x) => {
    const played = gamesPlayed(x);
    return {
      key: x.key, name: x.name, pos: x.pos || null, espnId: x.espnId || null, min: avg(x.games, 'min'), played: played.size,
      missed: [...all.values()].filter((g) => !played.has(g.gameId)).sort((a, b) => String(b.date).localeCompare(String(a.date))),
      rows: roster.filter((p) => p.key !== x.key).map((p) => { const b = boostOf(p, x, season); return b ? { key: p.key, player: p.name, pos: p.pos || null, team, ...b, big: isBig(b) } : null; }).filter(Boolean),
    };
  }).sort((a, b) => (b.min ?? 0) - (a.min ?? 0) || String(a.name).localeCompare(String(b.name)));
}
