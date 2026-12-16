// Where each player stood on one night (Vincent, 2026-12-14: "are we storing the final lineup after each game to find out
// if those positions really held true?", then "yes, store nightly positions then run the PG test"). ESPN's box score
// places a player only as G / F / C and the position book (`positionBook` in vs-position.js) gave him one position for
// the whole season, the best slot any stored pull ever showed: a guard listed PG1 for one night counted as a PG in every
// game. A night's file places every player who played that night by that night's own word:
//   1. he started (the box score's flag) and RotoWire's five names him: its position that night (`from: 'lineup'`);
//   2. that night's PropFinder depth chart: his slot, the lowest depth he holds (`from: 'depth'`);
//   3. that night's PropFinder roster position, G → SG and F → SF as the board's envPosFor reads it (`from: 'roster'`);
//   4. ESPN's group, G / F / C (`from: 'espn'`), shown at both spots it covers (`WIDE`).
// RotoWire's five ranks first: on the stored nights of Nov 8 – Dec 8 it was the closer five on 25 of the 29 team-nights
// where it and PropFinder's differed (`docs/claude/nba.md`, "PropFinder's starters against ours"). Each team also keeps
// who started and whether RotoWire's five was that five. Pure: lib/nba/store.js reads and writes the file.
import { normName } from '../nhl-data/model-key';
import { POS_TABS } from './vs-position-pure';

export const NIGHT_POSITIONS_VERSION = 1;
const SLOT_POS = { G: 'SG', F: 'SF' };
const rosterPos = (pos) => (pos ? SLOT_POS[pos] || (POS_TABS.includes(pos) ? pos : null) : null);

/** The depth chart's slots for every player: key → { slot, depth }, the lowest depth he holds (ties: PG first … C). */
function depthSlots(depth) {
  const out = {};
  for (const slots of Object.values(depth || {})) {
    for (const slot of POS_TABS) {
      for (const x of slots?.[slot] || []) {
        if (!x?.key) continue;
        const d = Number.isFinite(Number(x.depth)) ? Number(x.depth) : 99;
        if (!out[x.key] || d < out[x.key].depth) out[x.key] = { slot, depth: d };
      }
    }
  }
  return out;
}

/**
 * One night's positions from its stored box scores (`results`: the night's final games, lib/nba/espn.js parseSummary),
 * its PropFinder pull (`pull.data.players` / `pull.data.depth`, the night's last pull) and RotoWire's lineups (the
 * night's last read, `{ teams: { ABBR: { status, starters: [{ pos, name }] } } }`). Null until every game is final.
 */
export function nightPositions({ date, results, pull = null, lineups = null, at = null }) {
  const games = (results || []).filter(Boolean);
  if (!games.length || games.some((g) => !g.final)) return null;
  const roster = {};
  for (const p of pull?.data?.players || []) if (p?.key && !roster[p.key]) roster[p.key] = rosterPos(p.pos);
  const slots = depthSlots(pull?.data?.depth);
  const players = {};
  const teams = {};
  for (const g of games) {
    for (const team of [g.away, g.home]) {
      const lu = lineups?.teams?.[team] || null;
      const five = new Map((lu?.starters || []).filter((s) => s?.name && POS_TABS.includes(s.pos)).map((s) => [normName(s.name), s.pos]));
      const started = [];
      for (const p of g.players || []) {
        if (p.team !== team || p.played === false || !(Number(p.min) > 0)) continue;
        const key = normName(p.name);
        if (!key) continue;
        const slot = slots[key] || null;
        let pos = null; let from = null;
        if (p.starter && five.has(key)) { pos = five.get(key); from = 'lineup'; }
        else if (slot) { pos = slot.slot; from = 'depth'; }
        else if (roster[key]) { pos = roster[key]; from = 'roster'; }
        else if (p.pos) { pos = p.pos; from = 'espn'; }
        if (p.starter) started.push(key);
        players[key] = {
          name: p.name, team, gameId: g.id, espnId: p.espnId ?? null, pos, from, starter: !!p.starter,
          slot: slot ? slot.slot : null, depth: slot && slot.depth !== 99 ? slot.depth : null,
          lineupPos: five.get(key) || null, roster: roster[key] || null, min: p.min ?? null,
        };
      }
      const named = [...five.keys()];
      teams[team] = {
        gameId: g.id, started, lineup: lu ? { status: lu.status || null, five: named } : null,
        sameFive: lu && named.length === 5 && started.length === 5 ? named.every((k) => started.includes(k)) : null,
        missed: lu ? started.filter((k) => !five.has(k)) : null,
      };
    }
  }
  const counts = { players: 0, lineup: 0, depth: 0, roster: 0, espn: 0, none: 0 };
  for (const x of Object.values(players)) { counts.players++; counts[x.from || 'none']++; }
  return {
    version: NIGHT_POSITIONS_VERSION, date, at,
    pullAt: pull?.at || null, lineupsAt: lineups?.fetchedAt || lineups?.at || null,
    counts, teams, players,
  };
}

/** A night's file as the book vsPositionRows reads: key → { pos, from, night: true }. */
export function nightBook(file) {
  const out = {};
  for (const [key, x] of Object.entries(file?.players || {})) if (x?.pos) out[key] = { pos: x.pos, from: x.from, night: true };
  return out;
}

/**
 * A player's games placed by their nights' files, for the position under each bar of the card's graph (Vincent,
 * 2026-12-16: "can we do the same for basketball", after the NHL card's "C2"): the night's date (`day`, else `date`) →
 * { pos, starter, from, slot, depth }. `files`: the night's date → its file; `keys`: the names he is filed under (his
 * PropFinder key, his normalised name). A night whose file has him against another opponent than the log's (a log dated a
 * day late, `date` before `day` existed, on a back-to-back) places nothing rather than the other game.
 */
export function nightsOfGames(games, files, keys) {
  const out = {};
  for (const g of games || []) {
    const day = g?.day || g?.date;
    const file = day ? files?.[day] : null;
    if (!file?.players) continue;
    const x = (keys || []).map((k) => (k ? file.players[k] : null)).find(Boolean);
    if (!x?.pos) continue;
    const vs = Object.entries(file.teams || {}).find(([t, v]) => t !== x.team && v?.gameId != null && v.gameId === x.gameId)?.[0] || null;
    if (g.opp && vs && vs !== g.opp) continue;
    out[day] = { pos: x.pos, starter: !!x.starter, from: x.from || null, slot: x.slot || null, depth: x.depth ?? null };
  }
  return out;
}
