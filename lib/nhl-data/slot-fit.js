// The slot each skater played, settled against the box score once a game is final (Vincent, 2026-12-14: "fix the
// lineup reader and re-store the season"). The lineup read says where a team's skaters lined up; the box score says
// who dressed. Before this, a skater the read did not tie to the roster ("Pageau", "D’Astous", "M.Foligno", "MBN",
// "D Petey", "Mølgaard"), a late change ("X in for Y"), a read that came up a pair short (COL, 2026-12-12: the OCR of
// the club's graphic dropped Makar and Toews) or a defenseman the writers had playing forward (TBL, 2026-12-13:
// "Hedman stays up front") was stored with no line at all: 760 of 17,208 skater-games of 2026-27 to 2026-12-13, so
// counted at no slot in the by-line tables. Pure: `applyPositions` (positions.js) calls `fitTeamSlots` per team.
import { normName } from './model-key';
import { rosterMatcher } from './gamedaytweets';
import { unitsFromPairs } from './shift-report';

const FWD = ['LW', 'C', 'RW'];
export const groupOf = (pos) => (pos === 'D' ? 'D' : pos === 'G' ? 'G' : 'F');
const LINES = { F: 4, D: 3 };
// Seats a unit holds per position: a forward line one LW, one C, one RW; a pair two D.
const SEATS = { LW: 1, C: 1, RW: 1, D: 2 };
// A group counts as read when the lineup placed at least two whole units of it with skaters who dressed: below that
// (a forwards-only tweet, no lineup at all) its order is unknown and only the previous game can place a skater.
const READ_MIN = { F: 6, D: 4 };
// A slot in the other group stands when the skater's own group is full without him: Tampa Bay dressed seven
// defensemen and Hedman played the second line's right wing; Winnipeg's Bauer the fourth line's.
const FULL = { F: 12, D: 6 };

const validLine = (pos, line) => Number.isInteger(line) && line >= 1 && line <= (pos === 'D' ? LINES.D : LINES.F);
const seatKey = (pos, line) => `${pos}${line}`;

/**
 * The team's previous game's slots from the season rows (ROW_FIELDS order, `fields`): { ABBR → Map(playerId →
 * { pos, line }) }, each team's newest date before `date` with a lineup slot. The rows hold the settled slots, so a
 * season walked oldest first carries each game's fit into the next. The lines are the listed ones (`listed`), the
 * numbering the next game's read uses.
 */
export function prevSlotsFromRows(file, date) {
  const F = file?.fields || [];
  const ix = (k) => F.indexOf(k);
  const [iD, iId, iT, iP, iL] = ['date', 'playerId', 'team', 'pos', 'line'].map(ix);
  if ([iD, iId, iT, iP, iL].some((i) => i < 0)) return {};
  const iS = ix('listed');
  const lineOf = (r) => (iS >= 0 ? r[iS] : null) ?? r[iL];
  const newest = {};
  for (const r of file.rows || []) {
    if (!(r[iD] < date) || r[iL] == null) continue;
    if (!newest[r[iT]] || r[iD] > newest[r[iT]]) newest[r[iT]] = r[iD];
  }
  const out = {};
  for (const r of file.rows || []) {
    if (r[iL] == null || r[iD] !== newest[r[iT]] || !validLine(r[iP], Number(lineOf(r)))) continue;
    (out[r[iT]] ||= new Map()).set(r[iId], { pos: r[iP], line: Number(lineOf(r)) });
  }
  return out;
}

/**
 * One team's skaters in one final game against its lineup read → Map(skater → { pos, line, fix }) for every skater the
 * read (or the fit) places; a skater left out keeps his box-score code. `dressed` are the game record's skaters of the
 * team ({ id, name, pos, boxPos, toi }), `players` the snapshot team's players ({ key → { name, id, pos, line,
 * inLineup } }), `prev` the team's previous game's slots (Map(id → { pos, line }), or null).
 *
 * `fix` says what the box score settled (null: as read):
 *   'name'  the read wrote him in a way it could not tie to the roster ("Pageau", "MBN", "L.Hughes") — the box score's
 *           names can: his slot as written;
 *   'swap'  the read placed someone who did not dress and he took that seat (a late change);
 *   'short' the read left the seat empty (a dropped name, a pair or a line it did not read) and he took it;
 *   'order' the read came up whole units short and a missing unit's ice time put it above one the read numbered:
 *           that unit moved down a slot (COL, 2026-12-12);
 *   'prev'  his group was not read (a forwards-only tweet): his previous game's slot;
 *   'group' the read had him in the other group and his own group was full without him (Hedman at RW2).
 * A seat left by a skater who did not dress, or by one placed in the other group who belongs in his own, is free.
 */
export function fitTeamSlots(dressed, players, prev = null) {
  const out = new Map();
  const team = (dressed || []).filter((s) => groupOf(s.boxPos ?? s.pos) !== 'G');
  if (!team.length) return out;
  const boxGroup = (s) => groupOf(s.boxPos ?? s.pos);
  const entries = Object.entries(players || {}).map(([key, p]) => ({ key, ...p }))
    .filter((e) => e.inLineup !== false && ['LW', 'C', 'RW', 'D'].includes(e.pos));
  const ids = new Set(team.map((s) => s.id).filter((id) => id != null));
  const matched = new Map(); // skater → { e, fix }
  const used = new Set();
  const take = (s, e, fix = null) => { matched.set(s, { e, fix }); used.add(e); };

  // 1. The read's own entries: by id, then by the normalised name (an entry carrying another dressed skater's id is his).
  for (const s of team) {
    if (s.id == null) continue;
    const e = entries.find((x) => !used.has(x) && x.id != null && x.id === s.id);
    if (e) take(s, e);
  }
  for (const s of team) {
    if (matched.has(s)) continue;
    const n = normName(s.name);
    const e = entries.find((x) => !used.has(x) && !(x.id != null && ids.has(x.id)) && (x.key === n || normName(x.name) === n));
    if (e) take(s, e);
  }
  // 2. What the read could not tie to the roster, against the skaters who dressed: surnames, initials, typos.
  const rest = team.filter((s) => !matched.has(s));
  const loose = entries.filter((x) => !used.has(x) && !(x.id != null && ids.has(x.id)));
  if (rest.length && loose.length) {
    const match = rosterMatcher(rest.map((s) => ({ name: s.name, id: s.id, pos: s.boxPos ?? s.pos, ref: s })), { loose: true });
    for (const e of loose) {
      const hit = match(e.name || e.key, groupOf(e.pos));
      if (hit && !matched.has(hit.ref)) take(hit.ref, e, 'name');
    }
  }

  // 3. A slot in the other group stands only when his own group is full of dressed skaters without him.
  const ownCount = (G) => [...matched].filter(([s, m]) => boxGroup(s) === G && groupOf(m.e.pos) === G && validLine(m.e.pos, m.e.line)).length;
  for (const [s, m] of [...matched]) {
    const G = boxGroup(s);
    if (groupOf(m.e.pos) === G) continue;
    if (ownCount(G) >= FULL[G]) m.fix = m.fix || 'group';
    else matched.delete(s);
  }

  // 4. Seats: who holds what, what stands free (held by no dressed skater), and which free seats a non-dresser left.
  const held = {};
  for (const [, m] of matched) if (validLine(m.e.pos, m.e.line)) held[seatKey(m.e.pos, m.e.line)] = (held[seatKey(m.e.pos, m.e.line)] || 0) + 1;
  // A seat carried from an old lineup (`carried`) is no read of tonight's: one whose skater did not dress is empty.
  const ghostAt = {};
  for (const e of entries) if (!used.has(e) && !e.carried && validLine(e.pos, e.line)) ghostAt[seatKey(e.pos, e.line)] = (ghostAt[seatKey(e.pos, e.line)] || 0) + 1;
  const freeSeats = (G) => {
    const seats = [];
    for (let line = 1; line <= LINES[G]; line++) {
      for (const pos of G === 'D' ? ['D'] : FWD) {
        const k = seatKey(pos, line);
        let open = SEATS[pos] - (held[k] || 0);
        let ghosts = ghostAt[k] || 0;
        for (; open > 0; open--) seats.push({ pos, line, ghost: ghosts-- > 0 });
      }
    }
    return seats;
  };
  const seat = (s, pos, line, fix) => {
    matched.set(s, { e: { pos, line }, fix });
    held[seatKey(pos, line)] = (held[seatKey(pos, line)] || 0) + 1;
  };
  const toi = (s) => Number(s.toi) || 0;

  for (const G of ['F', 'D']) {
    // A skater matched with no seat (a seventh defenseman listed as a fourth pair) can still take one.
    const unplaced = team.filter((s) => boxGroup(s) === G && (!matched.has(s) || !validLine(matched.get(s).e.pos, matched.get(s).e.line)))
      .sort((a, b) => toi(b) - toi(a));
    if (!unplaced.length) continue;
    const readCount = ownCount(G);
    const prevOf = (s) => { const p = s.id != null ? prev?.get(s.id) : null; return p && groupOf(p.pos) === G && validLine(p.pos, p.line) ? p : null; };

    // 4a. Whole units missing (the read dropped a pair or a line, or carried one from an old lineup whose skaters did
    // not dress) and the skaters missing are exactly enough to fill them: they make up the units, most ice time first,
    // and each new unit goes in among the read's where its ice time puts it, the read's own units keeping the writer's
    // order (COL, 2026-12-12: the graphic's OCR read Kulak - Malinski and Juulsen - Burns; Makar 28:38 and Toews 23:14
    // are the first pair, not the third).
    let free = freeSeats(G);
    const per = G === 'D' ? 2 : 3;
    const emptyLines = [...new Set(free.map((x) => x.line))].filter((line) => free.filter((x) => x.line === line && !x.ghost).length === per);
    if (readCount >= READ_MIN[G] && unplaced.length === free.length && emptyLines.length * per === free.length) {
      const units = {};
      for (const [s, m] of matched) if (groupOf(m.e.pos) === G && validLine(m.e.pos, m.e.line)) (units[m.e.line] ||= []).push(s);
      const avg = (list) => list.reduce((a, s) => a + toi(s), 0) / list.length;
      const order = Object.keys(units).map(Number).sort((a, b) => a - b).map((line) => ({ line, members: units[line], toi: avg(units[line]), read: true }));
      for (let i = 0; i < unplaced.length; i += per) {
        const members = unplaced.slice(i, i + per);
        const at = order.findIndex((u) => u.read && u.toi < avg(members));
        order.splice(at < 0 ? order.length : at, 0, { members, read: false });
      }
      order.forEach((u, i) => {
        const line = i + 1;
        if (u.read) { for (const s of u.members) { const m = matched.get(s); matched.set(s, { e: { pos: m.e.pos, line }, fix: m.fix || (line !== u.line ? 'order' : null) }); } return; }
        // A new forward line's seats: his previous game's position, else the box score's, else what is left.
        const seats = G === 'D' ? ['D', 'D'] : [...FWD];
        const placeAt = new Map();
        for (const pick of [(s) => prevOf(s)?.pos, (s) => s.boxPos ?? s.pos]) {
          for (const s of u.members) { const want = pick(s); const j = seats.indexOf(want); if (!placeAt.has(s) && j >= 0) { placeAt.set(s, want); seats.splice(j, 1); } }
        }
        for (const s of u.members) if (!placeAt.has(s)) placeAt.set(s, seats.shift());
        for (const s of u.members) matched.set(s, { e: { pos: placeAt.get(s), line }, fix: 'short' });
      });
      for (const k of Object.keys(held)) delete held[k];
      for (const [, m] of matched) if (validLine(m.e.pos, m.e.line)) held[seatKey(m.e.pos, m.e.line)] = (held[seatKey(m.e.pos, m.e.line)] || 0) + 1;
      continue;
    }

    // 4b. His previous game's seat, when it stands free.
    const left = [];
    for (const s of unplaced) {
      const p = prevOf(s);
      const i = p ? free.findIndex((x) => x.pos === p.pos && x.line === p.line) : -1;
      if (i < 0) { left.push(s); continue; }
      const [x] = free.splice(i, 1);
      seat(s, x.pos, x.line, readCount >= READ_MIN[G] ? (x.ghost ? 'swap' : 'short') : 'prev');
    }
    // 4c. The rest, once the group's order is known: a seat a non-dresser left first, then the empty ones from the top
    // line down, the skater with the most ice time first (the box score's C / LW / RW is the roster's code, not the
    // night's: Guentzel and Goncalves are Cs in it, so it picks no seat).
    if (ownCount(G) < READ_MIN[G]) continue;
    free = free.sort((a, b) => (a.ghost === b.ghost ? a.line - b.line : a.ghost ? -1 : 1));
    for (const s of left) {
      if (!free.length) break;
      const x = free.shift();
      seat(s, x.pos, x.line, x.ghost ? 'swap' : 'short');
    }
  }

  for (const [s, m] of matched) out.set(s, { pos: m.e.pos, line: validLine(m.e.pos, m.e.line) ? m.e.line : null, fix: m.fix || null });
  return out;
}

/**
 * The forward lines numbered as played (Vincent, 2026-12-29, of Johnston in Montreal on 12-27: "Johnston was c1 against
 * Montreal. Not c2"): the writers list lines in their own order, and Dallas's second-listed line played the first line's
 * minutes. A final game's lines (a team's fit, Map(skater → { pos, line, fix })) take the line numbers in order of ice
 * time, each line by its median skater so one man hurt early or double-shifted does not move it; level lines keep the
 * listed order. A whole line moves together; the pairs keep theirs. Returns a new Map with `listed` (the line as read)
 * beside `line` (as played); a team with a line whose ice time is not on record keeps the listed order.
 */
export function numberAsPlayed(fit) {
  const lines = new Map();
  for (const [s, v] of fit) if (v.pos !== 'D' && v.line != null) lines.set(v.line, [...(lines.get(v.line) || []), Number(s.toi) || 0]);
  const median = (list) => { const x = [...list].sort((a, b) => a - b); const m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
  const listed = [...lines.keys()].sort((a, b) => a - b);
  const mins = new Map(listed.map((n) => [n, median(lines.get(n))]));
  const known = listed.every((n) => mins.get(n) > 0);
  const order = known ? [...listed].sort((a, b) => mins.get(b) - mins.get(a) || a - b) : listed;
  const played = new Map(order.map((n, i) => [n, listed[i]]));
  return new Map([...fit].map(([s, v]) => [s, { ...v, listed: v.line, line: v.pos !== 'D' && v.line != null ? played.get(v.line) : v.line }]));
}

/**
 * The final lineup of a game off the league's shift reports (`ev`: shift-report.js; Vincent, 2026-12-29: "I want the final
 * lineup per game stored. It's simple as that"): the men who skated together at five-on-five make the lines and the pairs.
 * The C1 is the center who played the most, all situations, and his line the first; the other lines, and the pairs, follow
 * by average ice time (by the center's alone, Steel's third line came out ahead of Hintz's in Montreal). Five-on-five
 * minutes alone made Stankoven the C1 over Aho 25 times and Karlsson over Eichel 16, their power-play and penalty-kill
 * shifts costing the first centers. A skater keeps the position he was read at; a seventh defenseman alone has no pair.
 * Without `ev` the listed lines are numbered by ice time (`numberAsPlayed`). `team`: the side's dressed skaters.
 */
export function linesAsPlayed(fit, team, ev = null) {
  const men = team || [];
  if (!fit.size || !ev?.secs || men.some((s) => s.id == null)) return numberAsPlayed(fit);
  const out = new Map([...fit].map(([s, v]) => [s, { ...v, listed: v.line }]));
  for (const s of men) if (!out.has(s)) out.set(s, { pos: s.boxPos ?? s.pos, line: null, listed: null, fix: null });
  const byId = new Map(men.map((s) => [s.id, s]));
  const toi = (id) => Number(byId.get(id).toi) || 0;
  const avg = (ids) => ids.reduce((t, id) => t + toi(id), 0) / ids.length;
  for (const [G, size] of [['F', 3], ['D', 2]]) {
    const group = men.filter((s) => (out.get(s).pos === 'D' ? 'D' : 'F') === G);
    if (group.length < READ_MIN[G]) continue;
    const alone = (u) => (G === 'D' && u.length === 1 ? 1 : 0);
    const units = unitsFromPairs(group.map((s) => s.id), ev.pairs || {}, size).sort((a, b) => alone(a) - alone(b) || avg(b) - avg(a));
    const first = G === 'F' && group.filter((s) => out.get(s).pos === 'C').sort((a, b) => toi(b.id) - toi(a.id))[0];
    if (first) units.unshift(...units.splice(units.findIndex((ids) => ids.includes(first.id)), 1));
    units.forEach((ids, i) => { for (const id of ids) out.get(byId.get(id)).line = G === 'F' ? Math.min(LINES.F, i + 1) : i < LINES.D && !alone(ids) ? i + 1 : null; });
  }
  return out;
}

/** A fit's skaters placed as the read wrote them (as read, a name tied by the box score, a slot across groups), in a group of seats. */
function asRead(fit, G) {
  let n = 0;
  for (const v of fit.values()) if (v.line != null && groupOf(v.pos) === G && (!v.fix || v.fix === 'name' || v.fix === 'group')) n += 1;
  return n;
}

/**
 * The stored read against the same tweet read again with today's reader (ingest.js `rereadSnapshot`; VGK, 2026-10-08:
 * "Barbashev-Eichel-Stone" went unread that night, so the first line was missing and the box score could only guess
 * where its three skaters played): per group of seats, the read that places more of the dressed skaters as written.
 * → the merged players ({ key → entry }, keys prefixed by group so the two reads cannot overwrite each other), or null
 * when the stored read places as many in both groups.
 */
export function pickRead(dressed, stored, reread, prev = null) {
  const a = fitTeamSlots(dressed, stored, prev);
  const b = fitTeamSlots(dressed, reread, prev);
  const take = { F: asRead(b, 'F') > asRead(a, 'F'), D: asRead(b, 'D') > asRead(a, 'D') };
  if (!take.F && !take.D) return null;
  const pick = (src, G) => Object.entries(src || {}).filter(([, p]) => p.inLineup !== false && p.line && groupOf(p.pos) === G).map(([k, p]) => [`${G}:${k}`, p]);
  return Object.fromEntries([...pick(take.F ? reread : stored, 'F'), ...pick(take.D ? reread : stored, 'D')]);
}
