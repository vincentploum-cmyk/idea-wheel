// Who really skated together, off the league's official shift reports (Vincent, 2026-12-29: "We need a more reliable
// source for lineups. Find it on the internet"): NHL.com posts one page a team after every game (TV / TH + the game's
// number), each skater's shifts with their start and end. All 280 pages of the 140 games of 2026-12-08 to 12-28 answered;
// the league's JSON shift feed was empty for 73 of those games, so it is not read. Pure: api.js fetches the pages.
import { normName } from './model-key';

const MIN_PAIR = 15;   // seconds together under which a pair is a line change, not a line
const secs = (t) => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };
const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&apos;/g, "'");

/** A report page → [{ name, shifts: [{ period, from, to }] }] (seconds of the period); [] when it is no report. */
export function parseShiftReport(html) {
  const text = decode(String(html || '').replace(/<[^>]+>/g, '|')).replace(/\s+/g, ' ').replace(/(\| ?)+/g, '|');
  const parts = text.split(/\|\d+ ([^|,]+, [^|]+)\|Shift #/);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    const [last, first] = parts[i].split(', ');
    const shifts = [...parts[i + 1].matchAll(/\|\d+\|(\d+|OT)\|(\d+:\d\d) \/ \d+:\d\d\|(\d+:\d\d) \/ \d+:\d\d\|/g)]
      .map((m) => ({ period: m[1] === 'OT' ? 4 : Number(m[1]), from: secs(m[2]), to: secs(m[3]) }));
    out.push({ name: `${first.trim()} ${last.trim()}`, last: last.trim(), shifts });
  }
  return out;
}

/**
 * The report's names against one side of the game record: by name, then by surname ("Anthony John (AJ) Greer" is the box
 * score's A.J. Greer). Where a name fits two men (Vancouver's two Elias Petterssons, a surname two share) the box score's
 * ice time says who is who.
 */
function idsOf(report, men) {
  const ids = new Map(); const taken = new Set();
  const played = (r) => r.shifts.reduce((s, x) => s + x.to - x.from, 0) / 60;
  const pass = (fits) => {
    const pairs = report.filter((r) => !ids.has(r)).flatMap((r) => men.filter((p) => !taken.has(p.id) && fits(r, p)).map((p) => ({ r, p, gap: Math.abs(played(r) - (Number(p.toi) || 0)) })));
    for (const { r, p } of pairs.sort((a, b) => a.gap - b.gap)) if (!ids.has(r) && !taken.has(p.id)) { ids.set(r, p.id); taken.add(p.id); }
  };
  pass((r, p) => normName(r.name) === normName(p.name));
  pass((r, p) => normName(p.name).endsWith(` ${normName(r.last)}`));
  return ids;
}

/**
 * Five-on-five time off a game's two reports: { secs: { playerId: seconds }, pairs: { 'a|b': seconds together } } with
 * a < b, both goalies in and five skaters a side. Null when a report is missing or a skater of the box score cannot be
 * found in it: half a read would put him on no line.
 */
export function evenStrength(game, awayHtml, homeHtml) {
  const goalies = new Set((game.goalies || []).map((g) => g.id));
  const on = new Map();
  for (const [html, abbr, side] of [[awayHtml, game.away.abbrev, 0], [homeHtml, game.home.abbrev, 1]]) {
    const report = parseShiftReport(html);
    const skaters = game.skaters.filter((s) => s.team === abbr);
    const ids = idsOf(report, [...skaters, ...(game.goalies || []).filter((g) => g.team === abbr)]);
    const found = new Set(ids.values());
    if (!report.length || skaters.some((s) => s.toi > 0 && !found.has(s.id))) return null;
    for (const [r, id] of ids) for (const x of r.shifts) for (let t = x.from; t < x.to; t++) {
      const k = x.period * 10000 + t;
      if (!on.has(k)) on.set(k, [new Set(), new Set()]);
      on.get(k)[side].add(id);
    }
  }
  const out = {}; const pairs = {};
  for (const sides of on.values()) {
    const men = sides.map((x) => [...x].filter((id) => !goalies.has(id)));
    if (sides.some((x, i) => men[i].length !== 5 || x.size !== 6)) continue;
    for (const list of men) {
      list.sort((a, b) => a - b);
      list.forEach((a, i) => { out[a] = (out[a] || 0) + 1; for (const b of list.slice(i + 1)) { const k = `${a}|${b}`; pairs[k] = (pairs[k] || 0) + 1; } });
    }
  }
  if (!Object.keys(out).length) return null;
  return { secs: out, pairs: Object.fromEntries(Object.entries(pairs).filter(([, v]) => v >= MIN_PAIR)) };
}

/** The split of `ids` into units of `size` (3 a line, 2 a pair; the last one short) that keeps the most shared ice time. */
export function unitsFromPairs(ids, pairs, size) {
  const men = [...ids].sort((a, b) => a - b);
  const together = (a, b) => (a == null || b == null ? 0 : pairs[a < b ? `${a}|${b}` : `${b}|${a}`] || 0);
  const seats = [...men, ...Array((size - (men.length % size)) % size).fill(null)];
  const best = new Map();
  // The lowest man left takes every set of mates in turn; what is left is solved once per set of men (a bit mask).
  const solve = (mask) => {
    if (!mask) return { sum: 0, units: [] };
    if (best.has(mask)) return best.get(mask);
    const [a, ...rest] = seats.map((_, i) => i).filter((i) => mask & (1 << i));
    const mates = size === 2 ? rest.map((b) => [b]) : rest.flatMap((b, i) => rest.slice(i + 1).map((c) => [b, c]));
    let top = null;
    for (const m of mates) {
      const unit = [a, ...m];
      const next = solve(unit.reduce((x, i) => x & ~(1 << i), mask));
      const sum = next.sum + unit.reduce((t, x, i) => t + unit.slice(i + 1).reduce((u, y) => u + together(seats[x], seats[y]), 0), 0);
      if (!top || sum > top.sum) top = { sum, units: [unit.map((x) => seats[x]).filter((x) => x != null), ...next.units] };
    }
    best.set(mask, top);
    return top;
  };
  return solve((1 << seats.length) - 1).units.filter((u) => u.length);
}
