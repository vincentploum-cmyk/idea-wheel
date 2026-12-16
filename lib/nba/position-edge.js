// His record at tonight's position (Vincent, 2026-12-16: "I need to see directly if a certain player performed well on that
// position, like how we indicate the edge in a green bar under a player if someone is out"). Each of his games this season is
// placed by its night's stored file (nba/<date>/positions.json, `nightsOfGames`); for every play the board prices, his record
// over the line in the games at the position he plays tonight against his games at his other spots. The "at SF edge" flag,
// the w/o edge's twin (board.js WO_EDGE): the record at the spot beats the price's chance by POS_EDGE.gap over POS_EDGE.n
// games or more, and beats his record at his other spots (POS_EDGE.other games or more there: a player who stood at one spot
// all season has no position split, only his season, which the chance already reads). A flag beside the play, not in the
// chance: on the stored nights of 2026-11-10 to 12-15 (531 player-games where the spot's record said 10+ points over his
// whole record), the spot's record said 57%, his whole record 41% (44% with the season's drift), they landed 51%: about half
// the gap held. This season only: last season's nights have no file. Pure: lib/nba/store.js reads the nights and the logs.
import { nightsOfGames } from './night-positions';
import { POS_TABS } from './vs-position-pure';
import { statOf, clears } from './picks';

export const POS_EDGE = { gap: 0.1, n: 8, other: 3 };
const WIDE = { G: 'SG', F: 'SF' };
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The position he plays tonight on the board: the spot his environment is read at, else his depth chart slot, else his roster position. */
export function tonightPos(p) {
  for (const x of [p?.envPos, p?.slot, p?.pos]) {
    const v = String(x || '').toUpperCase();
    if (POS_TABS.includes(v)) return v;
    if (WIDE[v]) return WIDE[v];
  }
  return null;
}

/** { hits, n, rate } over the line for a side, regular-season games only; null without one. */
function recordOf(games, { market, line, side }) {
  const v = games.filter((g) => g.type === 'REG' || !g.type).map((g) => clears(statOf(g, market), line, side)).filter((x) => x != null);
  const hits = v.filter(Boolean).length;
  return v.length ? { hits, n: v.length, rate: r3(hits / v.length) } : null;
}

/**
 * His record at `pos` and at his other spots for a play (`nights`: the night's date → { pos }, nightsOfGames' map): { pos,
 * at, other, edge } where `edge` = { pos, rate, hits, n, implied, gap, other } when the flag holds (POS_EDGE), else null.
 */
export function positionRecord(games, nights, pos, { market, line, side, implied = null }) {
  if (!pos || line == null) return null;
  const placed = (games || []).filter((g) => nights?.[g.day || g.date]?.pos);
  if (!placed.length) return null;
  const atSpot = placed.filter((g) => nights[g.day || g.date].pos === pos);
  const at = recordOf(atSpot, { market, line, side });
  const other = recordOf(placed.filter((g) => nights[g.day || g.date].pos !== pos), { market, line, side });
  let edge = null;
  if (at && other && implied != null && at.n >= POS_EDGE.n && other.n >= POS_EDGE.other && at.rate - implied >= POS_EDGE.gap && at.rate > other.rate) {
    edge = { pos, rate: at.rate, hits: at.hits, n: at.n, implied: r3(implied), gap: r3(at.rate - implied), other };
  }
  return { pos, at, other, edge };
}

/**
 * The board with the flag on every play it holds for (`posEdge` on the play: `positionRecord`'s edge; the board goes to the
 * page, so a play without one carries nothing and the card reads the record for any line off its own logs and nights):
 * `logs` = his key → his games (the slate's pull), `files` = the night's date → its stored positions file. A new board.
 */
export function withPositionEdges(board, { logs, files }) {
  if (!board?.games?.length || !files || !Object.keys(files).length) return board;
  const games = board.games.map((g) => {
    if (!g.sides) return g;
    const sides = Object.fromEntries(Object.entries(g.sides).map(([abbr, side]) => [abbr, side ? {
      ...side,
      players: (side.players || []).map((p) => {
        const own = logs?.[p.key];
        const pos = tonightPos(p);
        if (!own?.length || !pos || !p.plays?.length) return p;
        const nights = nightsOfGames(own, files, [p.key]);
        let any = false;
        const plays = p.plays.map((x) => {
          const edge = positionRecord(own, nights, pos, x)?.edge;
          if (!edge) return x;
          any = true;
          return { ...x, posEdge: edge };
        });
        return any ? { ...p, plays } : p;
      }),
    } : side]));
    return { ...g, sides };
  });
  return { ...board, games };
}
