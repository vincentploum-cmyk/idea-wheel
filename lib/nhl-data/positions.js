// Per-game position snapshots. The model looks at what a defense allows to
// each position, so every skater in a game gets a position and line slot from
// the lineup (LW / C / RW by line slot, D by pair, G). Nothing is frozen: each
// read re-captures every game from the newest lineup dated at or before it, so a
// warm-up tweet or preview update that only turns up after the game still
// corrects the game, and stored box scores are re-stamped from the snapshot.
import { readJson, writeJson } from '../nhl-store';
import { teamAbbrFromText, teamName } from './teams';
import { normName } from './names';
import { loadPlayers } from './rosters';
import { fetchPreview } from './api';
import { lineupRows } from './lineups';
import { PF_DEPTH_PATH, PF_INJURIES_PATH } from './propfinder-api';
import { reportedOut, dropReportedOut, lastLineupAt } from './reported-out';
import { dfUsable, dfPlayed } from './dailyfaceoff';
import { todayET } from './util';
import { fitTeamSlots, linesAsPlayed } from './slot-fit';
import { parseLineTweet, linesToPlayers } from './gamedaytweets';
import PREGAME_LINES from './pregame-lines.json';

export const positionsPath = (date) => `data/positions/${date}.json`;
// Each team's most recent captured lineup, so a game without one (or with holes in it)
// still fills every slot: data/lineups/last/<ABBR>.json.
export const lastLineupPath = (abbr) => `data/lineups/last/${abbr}.json`;

const FWD = ['LW', 'C', 'RW'];
// The slots a lineup fills: four forward lines of LW / C / RW and three defense pairs.
const SLOTS = [...[1, 2, 3, 4].flatMap((line) => FWD.map((pos) => [pos, line])), ...[1, 2, 3].flatMap((pair) => [['D', pair], ['D', pair]])];
const inLineup = (p) => p.inLineup !== false && !!p.line && ['LW', 'C', 'RW', 'D'].includes(p.pos);

/**
 * Fill the slots today's lineup leaves empty from the team's last known lineup
 * (`last` = the file lastLineupPath holds, or null): a player takes his old slot when
 * he is still on the roster and not already placed today. Carried players are in the
 * lineup (`inLineup: true`) and marked `carried` with the capture they came from.
 * `out` (a Set of roster keys, or null) are the players who do not dress tonight: never carried.
 * Returns { players, carried } with the number of slots filled.
 */
export function fillFromLastLineup(players, roster, last, sits = null) {
  if (!last?.players) return { players, carried: 0 };
  const out = { ...players };
  const taken = {};
  for (const p of Object.values(out)) if (inLineup(p)) taken[`${p.pos}|${p.line}`] = (taken[`${p.pos}|${p.line}`] || 0) + 1;
  const capacity = (pos) => (pos === 'D' ? 2 : 1);
  let carried = 0;
  for (const [pos, line] of SLOTS) {
    const key = `${pos}|${line}`;
    if ((taken[key] || 0) >= capacity(pos)) continue;
    // A player of the slot's own group on the roster (a forward never carries a stored pair slot; a last lineup read before the roster rule could hold one).
    const cand = Object.entries(last.players).find(([k, v]) => v.pos === pos && v.line === line && roster[k] && (!roster[k].pos || groupOf(roster[k].pos) === groupOf(pos)) && !(out[k] && inLineup(out[k])) && !out[k]?.carried && !sits?.has(k));
    if (!cand) continue;
    const [k, v] = cand;
    out[k] = { ...(out[k] || {}), name: roster[k].name, id: roster[k].id ?? v.id ?? null, team: roster[k].team ?? out[k]?.team, pos, line, inLineup: true, carried: true, carriedFrom: (v.carried && v.carriedFrom) || last.date || null };
    taken[key] = (taken[key] || 0) + 1;
    carried += 1;
  }
  return { players: out, carried };
}

/**
 * A forward line read short keeps the slots its skaters had (Vincent, 2026-11-14: Edmonton's rink with Hyman at C2 and
 * no right wing, Nugent-Hopkins gone, while the line on the ice was Kapanen - Nugent-Hopkins - Hyman). A read that drops
 * a name (a nickname the roster does not hold, a graphic the OCR half reads) places the two names left by their order,
 * so a winger lands at centre. When a line holds fewer than three placed forwards and each of them was on one same
 * line of the team's last known lineup, each takes the slot he had there; the hole is then filled from that lineup by
 * `fillFromLastLineup`, marked carried. A line whose skaters were not together last time is left as read. Pure:
 * → { players, kept } with the number of short lines put back.
 */
export function keepKnownSlots(players, last) {
  if (!last?.players) return { players, kept: 0 };
  const out = { ...players };
  let kept = 0;
  for (const line of [1, 2, 3, 4]) {
    const here = Object.keys(out).filter((k) => inLineup(out[k]) && out[k].pos !== 'D' && out[k].line === line);
    if (!here.length || here.length >= 3) continue;
    const was = here.map((k) => last.players[k]).map((v) => (v && v.line && v.pos !== 'D' && !v.carried ? v : null));
    if (was.some((v) => !v) || new Set(was.map((v) => v.line)).size !== 1 || new Set(was.map((v) => v.pos)).size !== was.length) continue;
    if (here.every((k, i) => out[k].pos === was[i].pos)) continue;
    here.forEach((k, i) => { out[k] = { ...out[k], pos: was[i].pos, slotKept: true }; });
    kept += 1;
  }
  return { players: out, kept };
}

/**
 * A forward line read short is completed from a whole lineup (Vincent, 2026-11-15: Edmonton's rink still without
 * Nugent-Hopkins the day after). The club's lineup graphic, read by OCR, gave "Kapanen Hyman" for the second line: the
 * read stood as the writers' final word over NHL.com's whole lineup, placed Hyman at centre by order, and was then
 * remembered as the team's last known lineup, so the fix that leaned on that memory had nothing right to lean on.
 * `refs` are whole lineups in the order they are trusted ([{ label, players }], on the roster's keys: NHL.com's
 * projected lineup, Daily Faceoff's, the last known). For each forward line with fewer than three placed skaters, the
 * first reference that has all of them together on that same line, whole, gives each his slot there and lends the missing
 * skater, marked `carried` from that reference, unless he is already placed elsewhere today or does not dress tonight
 * (`outKeys`, a Set of roster keys or null: the line is short because he is out, not because a name was dropped). Pure:
 * → { players, completed: [{ line, from, added }] }.
 */
export function completeShortLines(players, refs, outKeys = null) {
  const out = { ...players };
  const completed = [];
  for (const line of [1, 2, 3, 4]) {
    const here = Object.keys(out).filter((k) => inLineup(out[k]) && out[k].pos !== 'D' && out[k].line === line);
    if (!here.length || here.length >= 3) continue;
    for (const ref of refs || []) {
      const rp = ref?.players;
      if (!rp) continue;
      const was = here.map((k) => rp[k]).map((v) => (v && v.line && v.pos !== 'D' && v.pos !== 'G' && !v.carried ? v : null));
      // … together on the same line number as today's: a pair the reference has on another line is a change, left as read.
      if (was.some((v) => !v) || was.some((v) => v.line !== line)) continue;
      const mates = Object.keys(rp).filter((k) => rp[k].line === was[0].line && ['LW', 'C', 'RW'].includes(rp[k].pos) && !rp[k].carried);
      if (mates.length !== 3 || new Set(mates.map((k) => rp[k].pos)).size !== 3) continue;
      const missing = mates.filter((k) => !here.includes(k));
      if (missing.some((k) => (out[k] && inLineup(out[k])) || outKeys?.has(k))) continue;        // he is placed on another line today (a real change), or out tonight
      here.forEach((k, i) => { out[k] = { ...out[k], pos: was[i].pos, slotKept: true }; });
      for (const k of missing) out[k] = { ...(out[k] || {}), name: out[k]?.name || rp[k].name, id: out[k]?.id ?? rp[k].id ?? null, team: out[k]?.team ?? rp[k].team, pos: rp[k].pos, line, inLineup: true, carried: true, carriedFrom: ref.label };
      completed.push({ line, from: ref.label, added: missing.map((k) => out[k].name) });
      break;
    }
  }
  return { players: out, completed };
}

/**
 * A pair or a line the read left out whole is taken from a whole lineup (Vincent, 2026-12-14; COL, 2026-12-12: the OCR of
 * the club's graphic read Kulak - Malinski and Juulsen - Burns, so Makar and Toews were out of the 8:48 PM run, the last
 * before puck drop, and the slot carry had nothing to lend: the last lineup's third pair was Juulsen - Burns, placed).
 * For each group with at least two units read and a unit number empty, the first reference (`refs`, as for
 * completeShortLines: NHL.com's, Daily Faceoff's, the last known) holding a whole unit of skaters who are rostered, not
 * placed tonight and not out (`outKeys`) lends it, marked carried. When every unit read sits whole on one of the
 * reference's in the same order, all of them take the reference's order (Daily Faceoff's Toews - Makar, Kulak - Malinski,
 * Juulsen - Burns); else the lent unit takes the empty number. Pure: → { players, added: [{ group, from, line, names }] }.
 */
export function completeMissingUnits(players, refs, outKeys = null) {
  const out = { ...players };
  const added = [];
  for (const G of ['F', 'D']) {
    const inG = (p) => !!p && (G === 'D' ? p.pos === 'D' : FWD.includes(p.pos));
    const per = G === 'D' ? 2 : 3;
    const need = G === 'D' ? 3 : 4;
    const units = {};
    for (const k of Object.keys(out)) if (inLineup(out[k]) && inG(out[k])) (units[out[k].line] ||= []).push(k);
    const read = Object.keys(units).map(Number).filter((l) => l >= 1 && l <= need).sort((a, b) => a - b);
    const empty = Array.from({ length: need }, (_, i) => i + 1).filter((l) => !units[l]);
    if (read.length < 2 || !empty.length) continue;
    const free = (k) => out[k] && !inLineup(out[k]) && !outKeys?.has(k) && groupOf(out[k].pos) === G;
    for (const ref of refs || []) {
      const rp = ref.players || {};
      const refUnits = {};
      for (const [k, v] of Object.entries(rp)) if (inG(v) && v.line && v.inLineup !== false && !v.carried) (refUnits[v.line] ||= []).push(k);
      const take = Object.keys(refUnits).map(Number).sort((a, b) => a - b)
        .filter((l) => refUnits[l].length === per && refUnits[l].every(free)).slice(0, empty.length);
      if (!take.length) continue;
      // The read's units in the reference's numbering, when each sits whole on one of its units, in the same order.
      const map = {};
      let ordered = true;
      for (const l of read) {
        const ls = new Set(units[l].map((k) => (inG(rp[k]) && !rp[k].carried ? rp[k].line : null)));
        if (ls.size !== 1 || ls.has(null)) { ordered = false; break; }
        map[l] = [...ls][0];
      }
      ordered = ordered && read.every((l, i) => i === 0 || map[l] > map[read[i - 1]]) && !take.some((t) => Object.values(map).includes(t));
      const lent = take.map((t) => ({ ref: t, keys: refUnits[t] }));
      const order = ordered
        ? [...read.map((l) => ({ ref: map[l], keys: units[l], read: true })), ...lent].sort((a, b) => a.ref - b.ref).map((u, i) => ({ ...u, line: i + 1 }))
        : [...read.map((l) => ({ keys: units[l], read: true, line: l })), ...lent.map((u, i) => ({ ...u, line: empty[i] }))];
      for (const u of order) {
        for (const k of u.keys) {
          out[k] = u.read ? { ...out[k], line: u.line }
            : { ...out[k], name: out[k].name || rp[k].name, id: out[k].id ?? rp[k].id ?? null, pos: rp[k].pos, line: u.line, inLineup: true, carried: true, carriedFrom: ref.label };
        }
        if (!u.read) added.push({ group: G, from: ref.label, line: u.line, names: u.keys.map((k) => out[k].name) });
      }
      break;
    }
  }
  return { players: out, added };
}

/**
 * The snapshot in one line a team, for the lineup job's log (Vincent, 2026-11-15: Edmonton's rink without Nugent-Hopkins
 * while every source had him): what the rink will draw, so a read that went wrong can be seen without the store.
 * { ABBR: "lineup · L1 Podkolzin-McDavid-Draisaitl | L2 Kapanen-Nugent-Hopkins~-Hyman | … | D1 Ekholm-Bouchard …" }:
 * the source first, a slot nobody holds as "?", "~" after a skater carried from the last lineup, "!" after a name the
 * roster did not match (no id).
 */
export function linesSummary(file) {
  const out = {};
  const last = (n) => String(n || '').trim().split(' ').slice(1).join(' ') || String(n || '?');
  for (const g of Object.values(file?.games || {})) {
    for (const [abbr, t] of Object.entries(g.teams || {})) {
      const ps = Object.values(t.players || {}).filter(inLineup);
      const tag = (p) => `${last(p.name)}${p.carried ? '~' : ''}${p.id == null ? '!' : ''}`;
      const at = (pos, line) => ps.filter((p) => p.pos === pos && p.line === line).map(tag).join('+') || '?';
      const fwd = [1, 2, 3, 4].map((n) => `L${n} ${at('LW', n)}-${at('C', n)}-${at('RW', n)}`);
      const def = [1, 2, 3].map((n) => `D${n} ${ps.filter((p) => p.pos === 'D' && p.line === n).map(tag).join('-') || '?'}`);
      out[abbr] = `${t.source} · ${[...fwd, ...def].join(' | ')}`;
    }
  }
  return out;
}

/**
 * The lineup worth remembering from a team's capture, when enough of its placed skaters are its own. The carried ones are
 * kept, flagged: a forwards-only tweet remembered without them left the next capture (minutes later) no pairs to carry.
 * A flagged slot is lent again by fillFromLastLineup and is never evidence of a line (keepKnownSlots,
 * completeShortLines skip it).
 */
export function lineupToRemember(team, date, gameId) {
  if (!team?.players || !['lineup', 'gamedaytweets', 'preview', 'dailyfaceoff'].includes(team.source)) return null;
  const placed = Object.entries(team.players).filter(([, p]) => inLineup(p));
  const players = Object.fromEntries(placed.map(([k, p]) => [k, { name: p.name, id: p.id ?? null, pos: p.pos, line: p.line, ...(p.carried ? { carried: true, carriedFrom: p.carriedFrom || null } : {}) }]));
  return placed.filter(([, p]) => !p.carried).length >= 6 ? { date, gameId, source: team.source, capturedAt: team.meta?.capturedAt || null, ...(team.linesAt ? { linesAt: team.linesAt } : {}), players } : null;
}

/** Keep `team`'s capture as its last known lineup when it is newer than the one stored. */
export async function rememberLineup(abbr, team, date, gameId, prev = undefined) {
  const next = lineupToRemember(team, date, gameId);
  if (!next) return false;
  const last = prev === undefined ? await readJson(lastLineupPath(abbr)) : prev;
  if (last?.date && last.date > date) return false;
  await writeJson(lastLineupPath(abbr), { team: abbr, ...next });
  return true;
}
const SKIP = /^(scratched|injured|note|status report|suspended)\b/i;
const OUT_ROW = /^(scratched|injured|suspended)\b[^:]*:?\s*(.*)$/i;

// A beat writers' tweet from this long before puck drop (or after it) is the final word on the lines.
export { GDT_FINAL_WORD_MIN } from './lineup-read';
import { GDT_FINAL_WORD_MIN } from './lineup-read';

/** A position's group: forwards, defense, goalies. */
const groupOf = (pos) => (pos === 'D' ? 'D' : pos === 'G' ? 'G' : 'F');

// A first name as transliterations agree on it: a leading Y before a vowel dropped (Yegor / Egor, Yevgeni / Evgeni).
const firstOf = (first) => first.replace(/^y(?=[aeiou])/, '');
const nameParts = (n) => { const parts = normName(n).split(' '); return { first: firstOf(parts[0] || ''), last: parts.slice(1).join(' ') }; };
/** Whether two spellings name the same player: the same last name and a first name that starts alike (names.js's rule). */
export function sameName(a, b) {
  const ka = normName(a); const kb = normName(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const A = nameParts(a); const B = nameParts(b);
  return !!A.last && A.last === B.last && (A.first.slice(0, 3) === B.first.slice(0, 3) || A.first[0] === B.first[0]);
}
/**
 * The roster key a lineup name belongs to ({ normName → { name, id, pos } }): the exact key, else the one rostered
 * player it names by last name and a first name that starts alike (a preview's "Egor" against the roster's "Yegor";
 * 2026-10-31 a lineup spelling the roster did not hold put a skater on the snapshot twice — the lineup's entry without
 * an id and the roster's without a line — and the player card read the roster's). Null when none or several match.
 */
export function rosterKeyOf(roster, name) {
  const key = normName(name);
  if (!key) return null;
  if (roster?.[key]) return key;
  const hits = Object.keys(roster || {}).filter((k) => sameName(roster[k].name || k, name));
  return hits.length === 1 ? hits[0] : null;
}

const SINGLE_NAME = /^[A-Za-zÀ-ÿ'’.-]+( [A-Za-zÀ-ÿ'’.-]+){1,3}$/;

/**
 * The NHL.com preview's rows → { [abbrev]: { normName → { name, pos, line } } }. NHL.com lists a team's forward lines
 * first, then its defense pairs, then single names (an extra skater, then the goalies, the starter first). An
 * 11-forward, 7-defenseman night puts a two-name forward line among them (TBL at NSH, 2026-10-31: "Steven Stamkos --
 * Ryan O'Reilly" on top of Nashville's lines and "Jeffrey Viel -- Conor Geekie" under Tampa Bay's third; read as pairs
 * they pushed every real pair down a slot and made Nicolas Hague a goalie — Vincent: "Stamkos is never a defender").
 * `rosters` ({ ABBR: { normName → { pos } } }, the slate teams' rosters) decides a row's group as the tweet parser's
 * roster does: a pair holds a defenseman, two roster forwards side by side are a short forward line, a lone roster
 * defenseman takes the next pair and a lone roster forward the next line. Without a roster the order decides: a
 * two-name row is a pair only when it is one of the team's last three two-name rows, an earlier one a short forward
 * line; of the single names the last two are the goalies, any before them a seventh defenseman on the next pair.
 */
export function parseLineupRows(rows, rosters = null) {
  const teams = {};
  let cur = null;   // { abbr, roster, rows: [{ names }] }
  const flush = () => { if (cur) teams[cur.abbr] = { ...(teams[cur.abbr] || {}), ...lineupOfRows(cur.rows, cur.roster) }; cur = null; };
  for (const raw of rows || []) {
    const cell = String(raw || '').replace(/ /g, ' ').replace(/ +/g, ' ').trim();
    if (!cell) continue;
    if (/projected lineup/i.test(cell)) {
      flush();
      const abbr = teamAbbrFromText(cell.replace(/projected lineup/i, ''));
      cur = abbr ? { abbr, roster: rosters?.[abbr] || null, rows: [] } : null;
      continue;
    }
    if (!cur || SKIP.test(cell)) continue;
    const line = cell.replace(/\s+[–—-]{1,2}\s+/g, ' -- ').replace(/\s*--\s*/g, ' -- ');
    if (line.includes(' -- ')) {
      const names = line.split(' -- ').map((s) => s.trim()).filter(Boolean);
      if (names.length === 2 || names.length === 3) cur.rows.push({ names });
    } else if (cur.rows.length && SINGLE_NAME.test(line) && !/ at /i.test(line)) {
      // Single names after the lines: the extra skaters and the goalies.
      cur.rows.push({ names: [line] });
    }
  }
  flush();
  return teams;
}

/**
 * Who a preview says does not dress: the names on each team's "Scratched:" / "Injured:" / "Suspended:" rows, on the
 * roster's keys → { ABBR: Set(key) }. parseLineupRows drops those rows; the carries need them, or the forward scratched on
 * an 11-forward night comes back from the last lineup into the slot the lineup leaves empty.
 */
export function outOfRows(rows, rosters) {
  const out = {};
  let abbr = null;
  for (const raw of rows || []) {
    const cell = String(raw || '').replace(/ /g, ' ').replace(/ +/g, ' ').trim();
    if (/projected lineup/i.test(cell)) { abbr = teamAbbrFromText(cell.replace(/projected lineup/i, '')); continue; }
    const m = abbr && rosters?.[abbr] ? cell.match(OUT_ROW) : null;
    if (!m) continue;
    for (const name of m[2].replace(/\([^)]*\)/g, '').split(/[,;]/)) {
      const k = rosterKeyOf(rosters[abbr], name.trim());
      if (k) (out[abbr] ||= new Set()).add(k);
    }
  }
  return out;
}

/** One team's rows in order → its players by slot (the rule in parseLineupRows' comment; `roster` null = by order). */
function lineupOfRows(rows, roster) {
  const out = {};
  const posOf = (name) => { const k = roster ? rosterKeyOf(roster, name) : null; return (k && roster[k]?.pos) || null; };
  const multi = rows.filter((r) => r.names.length >= 2);
  const twos = multi.filter((r) => r.names.length === 2);
  const lastThree = new Set(twos.slice(-3));
  // A two-name row is a pair when the roster says so (a defenseman among the two, or no forward known), else by its place.
  const isPair = (r) => {
    if (!roster) return lastThree.has(r);
    const known = r.names.map(posOf);
    return known.some((p) => p === 'D') || !known.some((p) => p && groupOf(p) === 'F');
  };
  let fwdLine = 0; let dPair = 0;
  for (const r of multi) {
    if (r.names.length === 3 || !isPair(r)) {
      if (fwdLine >= 4) continue;
      fwdLine += 1;
      r.names.forEach((name, i) => { out[normName(name)] = { name, pos: FWD[i], line: fwdLine }; });
    } else {
      if (dPair >= 4) continue;
      dPair += 1;
      r.names.forEach((name) => { out[normName(name)] = { name, pos: 'D', line: dPair }; });
    }
  }
  // The single names: a roster defenseman (or, without a roster, any but the last two) is the seventh defenseman on the
  // next pair, a roster forward a thirteenth forward on the next line, a goalie or an unknown name a goalie, the starter first.
  const singles = rows.filter((r) => r.names.length === 1).map((r) => r.names[0]);
  let goalies = 0;
  singles.forEach((name, i) => {
    const rPos = posOf(name);
    const extraD = roster ? rPos === 'D' : i < singles.length - 2;
    const extraF = roster ? !!rPos && groupOf(rPos) === 'F' : false;
    if (extraD) { if (dPair < 4) { dPair += 1; out[normName(name)] = { name, pos: 'D', line: dPair }; } }
    else if (extraF) { if (fwdLine < 4) { fwdLine += 1; out[normName(name)] = { name, pos: 'LW', line: fwdLine }; } }
    else if (!rPos || rPos === 'G') { goalies += 1; out[normName(name)] = { name, pos: 'G', line: goalies === 1 ? 1 : 2 }; }
  });
  return out;
}

/**
 * Who dresses, off a preview newer than the tweet the lines stand on (Vincent, 2026-12-31: "bouchard played for edmonton last
 * night": the 11:45 AM skate had "Ekholm-Emberson (Bouchard not skating)", NHL.com at 1:01 PM Ekholm-Bouchard, Emberson
 * scratched). A skater the preview places and the tweet does not takes the slot of one the preview does not dress: his own
 * slot when that one holds it, else the first of his group (forward / defenseman). Everyone else keeps the tweet's slot.
 * Both maps are over the same roster (`mergeLineup`). Returns { players, swapped: [{ in, out }] }.
 */
export function dressedSince(players, preview) {
  const out = { ...players };
  const swapped = [];
  const dressed = (map) => Object.keys(map || {}).filter((k) => map[k].id != null && inLineup(map[k]));
  const now = new Set(dressed(preview));
  if (now.size < 18) return { players, swapped };   // a preview read short says nothing about who sits
  const gone = dressed(players).filter((k) => !now.has(k));
  for (const k of [...now].filter((x) => !(players[x] && inLineup(players[x])))) {
    const p = preview[k];
    const same = gone.filter((x) => groupOf(players[x].pos) === groupOf(p.pos));
    const off = same.find((x) => players[x].pos === p.pos && players[x].line === p.line) || same[0];
    if (!off) continue;
    gone.splice(gone.indexOf(off), 1);
    const { inLineup: _, ...who } = out[k] || p;
    out[k] = { ...who, pos: players[off].pos, line: players[off].line };
    out[off] = { ...players[off], line: null, inLineup: false };
    swapped.push({ in: p.name, out: players[off].name });
  }
  return { players: swapped.length ? out : players, swapped };
}

/**
 * The wings' sides on NHL.com's lines, off a beat writer's tweet from the day before (Vincent, 2026-12-31: "Guenther from Utah
 * is not lw2": the practice had "Yamamoto - Cooley - Guenther", NHL.com that night Guenther -- Cooley -- Yamamoto). Two wings
 * the tweet has on one line too, the other way round, take the tweet's sides; the lines and who dresses stay NHL.com's.
 * Both maps are over the same roster (`mergeLineup`). Returns { players, sides: [names of the pair] }.
 */
export function writerSides(players, tweeted) {
  const out = { ...players };
  const sides = [];
  const wing = (p, pos) => !!p?.line && inLineup(p) && p.pos === pos;
  for (const l of Object.keys(players).filter((k) => wing(players[k], 'LW'))) {
    const r = Object.keys(players).find((k) => wing(players[k], 'RW') && players[k].line === players[l].line);
    if (!r || !wing(tweeted?.[l], 'RW') || !wing(tweeted?.[r], 'LW') || tweeted[l].line !== tweeted[r].line) continue;
    out[l] = { ...players[l], pos: 'RW' };
    out[r] = { ...players[r], pos: 'LW' };
    sides.push([players[r].name, players[l].name]);
  }
  return { players: sides.length ? out : players, sides };
}

/** Each winger's games on either side in the season rows before `date` (lineup slots only): Map(playerId → { LW, RW }). */
export function sidesFromRows(file, date) {
  const [iD, iId, iP, iS] = ['date', 'playerId', 'pos', 'posSrc'].map((k) => (file?.fields || []).indexOf(k));
  const out = new Map();
  if ([iD, iId, iP, iS].some((i) => i < 0)) return out;
  for (const r of file.rows || []) {
    if (!(r[iD] < date) || r[iS] !== 'lineup' || (r[iP] !== 'LW' && r[iP] !== 'RW')) continue;
    if (!out.has(r[iId])) out.set(r[iId], { LW: 0, RW: 0 });
    out.get(r[iId])[r[iP]] += 1;
  }
  return out;
}

/** Games on the wing this season before a side never played is taken for NHL.com's slip. */
export const SIDE_GAMES = 15;
/**
 * A winger NHL.com lists on a side he has not played in SIDE_GAMES+ games this season changes sides with the line's other
 * winger, when that one has played there (Vincent, 2027-01-01: "Forsberg is never an rw1": NHL.com had Stamkos -- O'Reilly --
 * Forsberg, 39 games on the left and none on the right; Stamkos had one). Two who have both never played the other side stay
 * as listed: one of them has to move, and NHL.com knows which. `keep(l, r)`: a writer's tweet has the pair as listed. Returns { players, sides }.
 */
export function usualSides(players, played, keep = () => false) {
  const out = { ...players };
  const sides = [];
  const on = (pos, line) => Object.keys(players).find((k) => players[k].pos === pos && players[k].line === line && inLineup(players[k]));
  const games = (k) => played?.get(players[k].id) || { LW: 0, RW: 0 };
  for (const line of [1, 2, 3, 4]) {
    const [l, r] = [on('LW', line), on('RW', line)];
    if (!l || !r || keep(l, r)) continue;
    const [a, b] = [games(l), games(r)];
    const never = (g, side) => g[side] === 0 && g.LW + g.RW >= SIDE_GAMES;
    if (!(never(a, 'LW') && b.LW > 0) && !(never(b, 'RW') && a.RW > 0)) continue;
    out[l] = { ...players[l], pos: 'RW' };
    out[r] = { ...players[r], pos: 'LW' };
    sides.push([players[r].name, players[l].name]);
  }
  return { players: sides.length ? out : players, sides };
}

/**
 * A picture's lineup that still has an empty slot once NHL.com's has filled what it can, beside a whole NHL.com lineup: the
 * picture was misread, and the whole lineup stands (Vincent, 2027-01-01, Boston's rink with no LW1, C2 or RW2: "What the hell is this").
 */
export function pictureShort(tweet, preview, roster, abbr) {
  if (!(tweet?.meta?.image || tweet?.meta?.linesFrom?.image)) return false;
  const skaters = (map) => Object.values(map).filter((p) => p.pos !== 'G' && inLineup(p)).length;
  if (skaters(preview) < 18) return false;
  const refs = [{ label: 'NHL.com', players: preview }];
  const lines = completeShortLines(mergeLineup(tweet.players, roster, abbr), refs).players;
  return skaters(completeMissingUnits(lines, refs).players) < 18;
}

/**
 * A game held on the lines known before puck drop (pregame-lines.json, { gameId: { ABBR: the tweet } }; Vincent, 2027-01-01: "revert
 * the lineup back to the one that was known pre game"): that tweet stands for good, over the lines tweeted during the game and Daily
 * Faceoff's lines as played, and is not remembered as the team's last lineup. Null for every other game.
 */
export function pregameLines(gameId, abbr, roster, held = PREGAME_LINES) {
  const tw = held[gameId]?.[abbr];
  const lines = tw ? parseLineTweet(tw.text, Object.values(roster || {})) : null;
  return lines ? { players: linesToPlayers(lines), meta: { source: 'gamedaytweets', handle: tw.handle, date: tw.date, at: tw.at, url: tw.url, text: tw.text } } : null;
}

/** Every rostered player per team: { ABBR: { normName → { name, id, pos, line: null } } }. */
export function rosterMap(ref) {
  const byTeam = {};
  for (const p of Object.values(ref?.players || {})) {
    if (!p.onRoster || p.excluded || !p.team) continue;
    (byTeam[p.team] = byTeam[p.team] || {})[normName(p.name)] = { name: p.name, id: p.id, pos: p.pos, line: null };
  }
  return byTeam;
}


/**
 * Capture positions for every game on `date` from the stored lineups, falling
 * back to roster positions. Every game is re-captured on every call, started,
 * finished or not: the lineup sources are already limited to what was posted
 * before (or during) the game, so the newest read is the most accurate one.
 * `schedule` comes from the NHL schedule call; `lineups` is data/lineups/<date>.json.
 */
export async function snapshotPositions(date, schedule, lineups, played = null, today = todayET()) {
  // Before the game day Daily Faceoff's lines are the lineup, over any tweet or preview and whatever their age (Vincent, 2027-01-01).
  const eveOf = today < date;
  const [file, ref, depth, injuries] = await Promise.all([readJson(positionsPath(date)).then((f) => f || { date, games: {} }), loadPlayers(), readJson(PF_DEPTH_PATH).catch(() => null), readJson(PF_INJURIES_PATH).catch(() => null)]);
  const at = new Date().toISOString();
  const byTeam = rosterMap(ref);
  const lineupOf = Object.fromEntries((lineups?.games || []).map((g) => [g.gameId, g]));
  // Each slate team's last known lineup, to fill whatever today's capture leaves empty.
  const abbrs = [...new Set(schedule.flatMap((g) => [g.away, g.home]))];
  const lastOf = Object.fromEntries(await Promise.all(abbrs.map(async (abbr) => [abbr, await readJson(lastLineupPath(abbr)).catch(() => null)])));

  for (const g of schedule) {
    const parsed = parseLineupRows(lineupOf[g.id]?.rows || [], byTeam);
    const sits = outOfRows(lineupOf[g.id]?.rows || [], byTeam);
    const teams = {};
    for (const abbr of [g.away, g.home]) {
      const roster = byTeam[abbr] || {};
      // The order (Vincent, 2026-12-27): the beat writers' tweets, NHL.com's projected lineup, Daily Faceoff's chart, then
      // PropFinder's depth chart and the roster. (RotoWire, third on his list, keeps its lines for its subscribers.) A tweet
      // from the game day, or from the warm-up on, always stands; one from the day before (a practice, or last night's game)
      // stands while it is newer than the preview's lines. After the game the lines as played correct it (`dfPlayed`).
      const nhl = parsed[abbr] ? lineupOf[g.id] : null;
      const pinned = pregameLines(g.id, abbr, roster);
      const tweet = pinned || (lineups?.gdt?.[abbr]?.players ? lineups.gdt[abbr] : null);
      const holed = !!tweet && !!nhl && pictureShort(tweet, mergeLineup(parsed[abbr], roster, abbr), roster, abbr);
      const gdt = holed ? null : tweet;
      // PropFinder's depth chart is the chart of the day it was pulled: never for a game before that day.
      const pf = depth?.teams?.[abbr]?.players && !(depth.date && depth.date > date) ? depth.teams[abbr] : null;
      const nhlAt = nhl?.updated || null;
      const nhlLinesAt = nhl?.linesAt?.[abbr] || nhlAt;
      const nhlRevised = nhl?.revisedAt?.[abbr] || null;
      const gdtAt = gdt?.meta?.at || null;
      const start = Date.parse(g.startTimeUTC || '');
      const gdtMs = Date.parse(gdtAt || '');
      const finalWord = Number.isFinite(start) && Number.isFinite(gdtMs) && gdtMs >= start - GDT_FINAL_WORD_MIN * 60000 && gdtMs <= start + 4 * 3600000;
      const gameDay = !!gdt && gdt.meta?.date === date;
      const gdtWins = gdt && (!nhl || finalWord
        || gameDay || (gdtAt && nhlLinesAt ? gdtAt > nhlLinesAt : !!gdtAt));
      // Daily Faceoff's line combinations (dailyfaceoff.js): the game's lines as played come first ("Last Game", the next
      // morning). Before that they are the fallback: with no tweet that wins and no NHL.com
      // lineup, its lines stand when they were set within DF_MAX_AGE_DAYS of the game and are newer than any older
      // tweet on file; ahead of PropFinder's depth chart and the roster (Vincent, 2026-11-14).
      const dfEve = eveOf && !pinned && !!lineups?.df?.[abbr]?.players;
      const dfEntry = dfEve || (!pinned && dfUsable(lineups?.df?.[abbr], date)) ? lineups.df[abbr] : null;
      // (a tweet from game day or the warm-up always stands; a tweet from an earlier day only while it is the newer read)
      const df = dfEntry && (dfEve || dfPlayed(dfEntry, date) || (!nhl && (!gdt || (!finalWord && !gameDay && !(gdtAt && dfEntry.meta?.at && gdtAt >= dfEntry.meta.at))))) ? dfEntry : null;
      const fromLineup = df ? df.players : gdtWins ? gdt.players : nhl ? parsed[abbr] : gdt?.players || pf?.players || {};
      const source = df ? 'dailyfaceoff' : gdtWins ? 'gamedaytweets' : nhl ? 'lineup' : gdt ? 'gamedaytweets' : pf ? 'propfinder' : 'roster';
      let players = mergeLineup(fromLineup, roster, abbr);
      // A tweet before the warm-up gives the lines; a preview revised since says who dresses (dressedSince).
      const since = source === 'gamedaytweets' && !finalWord && nhl && nhlLinesAt && gdtAt && nhlLinesAt > gdtAt ? dressedSince(players, mergeLineup(parsed[abbr], roster, abbr)) : null;
      if (since) players = since.players;
      // NHL.com's lines, newer than the day before's tweet: the wings' sides stay as the writer saw them (writerSides).
      const eve = gdt?.meta?.date && gdt.meta.date <= date && Date.parse(date) - Date.parse(gdt.meta.date) <= 86400000;
      const sided = source === 'lineup' && eve ? writerSides(players, mergeLineup(gdt.players, roster, abbr)) : null;
      if (sided) players = sided.players;
      // … else a side a winger has never played this season is NHL.com's slip (usualSides), unless that writer has the pair so too.
      const seen = eve ? mergeLineup(gdt.players, roster, abbr) : null;
      const usual = source === 'lineup' && played ? usualSides(players, played, (l, r) => !!seen && seen[l]?.pos === 'LW' && seen[r]?.pos === 'RW' && !!seen[l].line && seen[l].line === seen[r].line) : null;
      if (usual) players = usual.players;
      // Empty slots (no lineup yet, or a partial one) take the team's last known lineup, when
      // it is dated and no newer than the game (a past date settled after today's capture, or
      // a file from before the date was recorded, must not lend it lines).
      const last = lastOf[abbr]?.date && lastOf[abbr].date <= date ? lastOf[abbr] : null;
      // A line read short (a name dropped) keeps the slots its skaters had; the hole is filled below (keepKnownSlots).
      // … completed from a whole lineup: NHL.com's projected one, Daily Faceoff's, then the last known (completeShortLines).
      const refs = [
        nhl && source !== 'lineup' ? { label: 'NHL.com', players: mergeLineup(parsed[abbr], roster, abbr) } : null,
        dfEntry && source !== 'dailyfaceoff' ? { label: 'Daily Faceoff', players: mergeLineup(dfEntry.players, roster, abbr) } : null,
        last ? { label: `the last lineup (${last.date})`, players: last.players } : null,
      ].filter(Boolean);
      // Who does not dress tonight is never carried back: the preview's scratched and injured, the players PropFinder's
      // depth chart left off as out, and on an eleven-and-seven night as read (a seventh defenseman placed) every other forward.
      const own = Object.values(players).filter(inLineup);
      const elevenSeven = own.filter((p) => p.pos !== 'D').length === 11 && own.filter((p) => p.pos === 'D').length === 7;
      // … and whoever the injury report lists out since the newest lineup naming him (reported-out.js): off the lineup too.
      const linesAt = source === 'dailyfaceoff' ? df.meta?.at : source === 'gamedaytweets' ? gdtAt : source === 'lineup' ? nhlLinesAt : null;
      const reported = reportedOut({
        rows: injuries?.rows, team: abbr, roster, keyOf: (n) => rosterKeyOf(roster, n), startTimeUTC: g.startTimeUTC,
        prior: file.games?.[g.id]?.teams?.[abbr]?.reported,
        lineups: [
          { at: linesAt, players },
          nhl ? { at: nhlLinesAt, players: mergeLineup(parsed[abbr], roster, abbr) } : null,
          gdt ? { at: gdtAt, players: mergeLineup(gdt.players, roster, abbr) } : null,
          dfEntry ? { at: dfEntry.meta?.at, players: mergeLineup(dfEntry.players, roster, abbr) } : null,
          last ? { at: lastLineupAt(last, date), players: last.players } : null,
        ].filter(Boolean),
      });
      const dropped = dropReportedOut(players, reported);
      players = dropped.players;
      const outKeys = new Set([
        ...Object.keys(reported),
        ...(sits[abbr] || []),
        ...(source === 'propfinder' ? (pf.meta?.absent || []).map((n) => rosterKeyOf(roster, n)).filter(Boolean) : []),
        ...(elevenSeven ? Object.keys(players).filter((k) => !inLineup(players[k]) && groupOf(players[k].pos) === 'F') : []),
      ]);
      const done = completeShortLines(players, refs, outKeys);
      players = done.players;
      // … and a pair or a line it left out whole, from the first of them that has it whole (completeMissingUnits).
      const units = completeMissingUnits(players, refs, outKeys);
      players = units.players;
      const short = { kept: done.completed.length };
      const filled = fillFromLastLineup(players, roster, last, outKeys);
      players = filled.players;
      teams[abbr] = {
        source, players, linesAt: linesAt || null,
        ...(Object.keys(reported).length ? { reported } : {}),
        carried: filled.carried ? { count: filled.carried, date: last.date || null, source: last.source || null } : null,
        // When each source last changed and when we read it, so the rink can say so.
        meta: {
          nhlUpdated: nhlAt, nhlRevised, nhlFetchedAt: lineupOf[g.id]?.fetchedAt || lineups?.fetchedAt || null,
          gdtAt, gdtDate: gdt?.meta?.date || null, gdtFetchedAt: gdt?.meta?.fetchedAt || null,
          handle: gdt?.meta?.handle || null, url: gdt?.meta?.url || null, date: gdt?.meta?.date || null, at: gdtAt,
          // A "same lineup" tweet standing for the lines before it, or a line-change tweet applied onto them (the rink's pill says so).
          gdtConfirmed: !!gdt?.meta?.confirmed, gdtChanged: gdt?.meta?.changed || 0,
          // Lines read off the tweet's lineup graphic (lineup-image.js), not its text.
          gdtImage: gdt?.meta?.image || gdt?.meta?.linesFrom?.image || null,
          ...(pinned ? { pregame: true } : {}),
          ...(holed ? { pictureShort: tweet.meta?.url || true } : {}),
          pfAt: source === 'propfinder' ? depth?.at || null : null,
          ...(dropped.removed.length ? { reportedOut: dropped.removed } : {}),
          ...(since?.swapped.length ? { dressedSince: since.swapped } : {}),
          ...(sided?.sides.length ? { writerSides: sided.sides } : {}),
          ...(usual?.sides.length ? { usualSides: usual.sides } : {}),
          slotsKept: short.kept || 0, completed: done.completed, unitsAdded: units.added,
          // Daily Faceoff's lines: when they were set, whose report they follow, the post and the page.
          ...(dfEve ? { dfEve: true } : {}),
          ...(source === 'dailyfaceoff' ? { dfAt: df.meta.at || null, dfGameDay: df.meta.date === date, dfLastGame: !!df.meta.lastGame, dfBy: df.meta.by || null, dfUrl: df.meta.url || df.meta.page || null, dfFetchedAt: df.meta.fetchedAt || null } : {}),
          capturedAt: at,
        },
      };
    }
    file.games[g.id] = { away: g.away, home: g.home, startTimeUTC: g.startTimeUTC || null, state: g.state || null, capturedAt: at, teams };
  }
  file.updatedAt = at;
  await writeJson(positionsPath(date), file);
  // Remember each team's own capture as its last known lineup (the newest capture wins); never a game still a day off, whose
  // date would keep tonight's game from reading or writing the team's last lineup.
  for (const [id, g] of eveOf ? [] : Object.entries(file.games)) {
    for (const abbr of [g.away, g.home]) {
      if (g.teams?.[abbr] && !g.teams[abbr].meta?.pregame) await rememberLineup(abbr, g.teams[abbr], date, Number(id), lastOf[abbr] ?? null).catch(() => false);
    }
  }
  return { date, games: Object.keys(file.games).length, capturedAt: at, lines: linesSummary(file) };
}

/**
 * A team's lineup entries over its roster, one entry a player: a lineup name the roster spells otherwise lands under
 * the roster's key with the roster's id and spelling (the box score, the last-lineup fill and the card all look him up
 * by that key), and a roster player the lineup does not place keeps his roster position with no line (`inLineup: false`).
 * `fromLineup` and `roster` are { normName → { name, id?, pos, line } }.
 */
export function mergeLineup(fromLineup, roster, abbr) {
  const players = {};
  for (const [key, v] of Object.entries(fromLineup || {})) {
    const rk = (v.id != null && Object.keys(roster || {}).find((k) => roster[k].id === v.id)) || rosterKeyOf(roster, v.name || key) || key;
    const r = roster?.[rk] || null;
    players[rk] = { ...v, name: r?.name || v.name, id: v.id ?? r?.id ?? null, team: abbr };
  }
  // Roster players missing from the lineup keep their roster position (no line).
  for (const [key, v] of Object.entries(roster || {})) if (!players[key]) players[key] = { ...v, team: abbr, inLineup: false };
  return players;
}

/** Position and line slot the snapshot holds for a skater in a game ({ pos, line }), or null. */
export function snapshotSlot(snapshot, gameId, team, name) {
  const p = snapshot?.games?.[gameId]?.teams?.[team]?.players?.[normName(name)];
  if (!p || p.inLineup === false || !['LW', 'C', 'RW', 'D'].includes(p.pos)) return null;
  const line = Number(p.line);
  // Four forward lines, three pairs: a slot beyond that is no slot.
  return { pos: p.pos, line: Number.isInteger(line) && line >= 1 && line <= (p.pos === 'D' ? 3 : 4) ? line : null };
}

/** Position the snapshot holds for a skater in a game, or null. */
export function snapshotPos(snapshot, gameId, team, name) {
  return snapshotSlot(snapshot, gameId, team, name)?.pos || null;
}

/** The slot label a box-score row is logged under: LW1 … RW4 by forward line, D1 … D3 by pair; null without a line. */
/**
 * A skater's lineup slot on a date's position snapshot, by id first, then by name:
 * { date, team, opp, venue, pos, line, source, inLineup } or null when he is not on the slate.
 */
export function slotOnSnapshot(file, { id = null, name = '', team = null } = {}) {
  const key = normName(name);
  for (const g of Object.values(file?.games || {})) {
    for (const abbr of [g.away, g.home]) {
      if (team && abbr !== team) continue;
      const t = g.teams?.[abbr];
      if (!t?.players) continue;
      // Every entry that is him (a snapshot written before mergeLineup could hold him twice: the lineup's entry
      // under its own spelling without an id, the roster's with the id and no line); the one placed in the lineup
      // — the chip the rink draws — wins, by id first, then by key, then by the name itself.
      const mine = Object.entries(t.players).filter(([k, p]) => (id != null && p.id === id) || (key && k === key) || (key && sameName(p.name || k, name)));
      if (!mine.length) continue;
      const rank = ([k, p]) => (inLineup(p) ? 0 : 4) + (id != null && p.id === id ? 0 : k === key ? 1 : 2);
      const [, hit] = mine.sort((a, b) => rank(a) - rank(b))[0];
      return { date: file.date || null, team: abbr, opp: abbr === g.away ? g.home : g.away, venue: abbr === g.away ? 'A' : 'H', pos: hit.pos || null, line: hit.line ?? null, source: t.source || null, inLineup: hit.inLineup !== false, carried: !!hit.carried };
    }
  }
  return null;
}

export function slotLabel(pos, line) {
  return pos && line ? `${pos}${line}` : null;
}

/**
 * Skaters in a game record take the position and line slot the snapshot holds
 * for them and remember where it came from: 'lineup' (the lineup read for the
 * game, before or after it) or 'box' (the box score's roster code, no line).
 * The line slot (`line`: forward line 1-4 or defense pair 1-3) is what logs the
 * box score per line (an LW3 and an LW2 are kept apart). Re-applying with a newer
 * snapshot replaces what an earlier one set, and a skater the newer snapshot
 * no longer places goes back to his box-score code, so the stored game always
 * reads like the latest lineup information.
 * The read is settled against who dressed (`fitTeamSlots`, slot-fit.js, since 2026-12-14): a name the read could not
 * tie to the roster, a late change, a read a unit short and a defenseman played up front each land on the seat he
 * played, `slotFix` on the skater saying which; `prev` ({ ABBR → Map(id → { pos, line }) }, `prevSlotsFromRows`) is
 * each team's previous game, for a group the read left out or units read a slot high.
 * The forward lines are then read off the shift reports (`linesAsPlayed`, numbered in the listed order): `line` is the line as played,
 * `listed` the one the read gave him, which is what any pre-game figure reads (`listedLine`).
 * Returns { applied, changed }: skaters placed by the snapshot, and skaters whose
 * position, line, source or fix differs from what the record held.
 */
export function applyPositions(games, snapshot, source = 'lineup', prev = null) {
  let applied = 0;
  let changed = 0;
  for (const g of games) {
    for (const s of g.skaters) s.boxPos = s.boxPos ?? s.pos;
    const fits = new Map();
    for (const team of new Set(g.skaters.map((s) => s.team))) {
      const players = snapshot?.games?.[g.id]?.teams?.[team]?.players;
      if (!players) continue;
      const dressed = g.skaters.filter((s) => s.team === team);
      for (const [s, v] of linesAsPlayed(fitTeamSlots(dressed, players, prev?.[team] || null), dressed, g.ev, g.id)) fits.set(s, v);
    }
    for (const s of g.skaters) {
      const before = `${s.pos}|${s.line ?? ''}|${s.listed ?? ''}|${s.posSource || ''}|${s.slotFix || ''}`;
      const slot = fits.get(s);
      if (slot) {
        s.pos = slot.pos; s.line = slot.line; s.listed = slot.listed; s.posSource = source; applied += 1;
        if (slot.fix) s.slotFix = slot.fix; else delete s.slotFix;
      } else { s.pos = s.boxPos; s.line = null; s.listed = null; s.posSource = 'box'; delete s.slotFix; }
      if (`${s.pos}|${s.line ?? ''}|${s.listed ?? ''}|${s.posSource}|${s.slotFix || ''}` !== before) changed += 1;
    }
  }
  return { applied, changed };
}

/**
 * The NHL.com game preview stays online after the game, so a game that was
 * never snapshotted (a backfill, a missed refresh) can still get its
 * projected pre-game positions. Returns a snapshot for that one game or null.
 */
export async function snapshotFromPreview(game) {
  const [preview, ref] = await Promise.all([fetchPreview(game.id).catch(() => null), loadPlayers().catch(() => null)]);
  if (!preview) return null;
  const parsed = parseLineupRows(lineupRows(preview.markdown), ref ? rosterMap(ref) : null);
  const teams = {};
  for (const abbr of [game.away.abbrev, game.home.abbrev]) {
    if (!parsed[abbr]) continue;
    teams[abbr] = { source: 'preview', players: Object.fromEntries(Object.entries(parsed[abbr]).map(([k, v]) => [k, { ...v, team: abbr }])) };
  }
  if (!Object.keys(teams).length) return null;
  return { games: { [game.id]: { away: game.away.abbrev, home: game.home.abbrev, teams, capturedAt: new Date().toISOString(), fromPreview: true } } };
}

/**
 * A snapshot team → the text rows the model's lineup parser reads
 * ("Ducks projected lineup", "LW -- C -- RW" per line, "D -- D" per pair).
 * `display` maps player id → the spelling the matchup workbook uses.
 */
// The third name of a two-forward line in the rows the model reads: the model's parser takes a three-name row as a
// forward line and a two-name row as a defense pair (never change the model's parsers; change the builders), so an
// 11-forward night's short line goes out with a placeholder no skater matches in its empty slot, and its two forwards stay confirmed in
// the lineup at their slots (until 2026-10-31 the short line was left out and Stamkos and O'Reilly, TBL at NSH, read as
// not in the lineup).
export const SHORT_LINE_FILL = '—';
export function lineupRowsFromSnapshot(abbr, team, display = {}) {
  const players = Object.values(team?.players || {}).filter((p) => p.inLineup !== false && p.line);
  if (!players.length) return [];
  const nm = (p) => (p.id != null && display[p.id]) || p.name;
  const rows = [`${teamName(abbr)} projected lineup`];
  const order = { LW: 0, C: 1, RW: 2 };
  // A mate of a skater reported out keeps his place with the same placeholder: the parser reads no unit written short.
  const holes = team?.meta?.reportedOut || [];
  for (let line = 1; line <= 4; line++) {
    const f = players.filter((p) => p.line === line && order[p.pos] != null).sort((a, b) => order[a.pos] - order[b.pos]);
    if (f.length === 3) rows.push(f.map(nm).join(' -- '));
    // The placeholder takes the empty slot: the parser reads the three names as LW / C / RW by place, so a C + RW
    // line written "C -- RW -- —" read as LW + C. Two forwards on one slot keep it third.
    else if (f.length === 2) rows.push((f[0].pos !== f[1].pos ? ['LW', 'C', 'RW'].map((slot) => { const p = f.find((x) => x.pos === slot); return p ? nm(p) : SHORT_LINE_FILL; }) : [...f.map(nm), SHORT_LINE_FILL]).join(' -- '));
    else if (f.length === 1 && holes.some((h) => h.pos !== 'D' && h.line === line)) rows.push(['LW', 'C', 'RW'].map((slot) => (f[0].pos === slot ? nm(f[0]) : SHORT_LINE_FILL)).join(' -- '));
  }
  for (let pair = 1; pair <= 4; pair++) {
    const d = players.filter((p) => p.line === pair && p.pos === 'D');
    if (d.length === 2) rows.push(d.map(nm).join(' -- '));
    else if (d.length === 1 && holes.some((h) => h.pos === 'D' && h.line === pair)) rows.push(`${nm(d[0])} -- ${SHORT_LINE_FILL}`);
  }
  return rows.length > 1 ? rows : [];
}
