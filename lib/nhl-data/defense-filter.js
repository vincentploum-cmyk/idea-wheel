import { defenseTabText, spotFromTab } from './propfinder-csv';

/**
 * The Matchups tab's filter (Vincent, 2026-12-29: "I need filters at the top of the matchup tab. For example l5 and over
 * 2.0 goals allowed per game to centers"). A rule reads one cell of the opponent's PropFinder table, the figure printed
 * on the page: { tab: 'l5', stat: 'g', pos: 'C', dir: 'over', value: '2.0' }. Pure; safe in the browser.
 */
export const FILTER_POS = [['C', 'centers'], ['LW', 'left wings'], ['RW', 'right wings'], ['D', 'defensemen'], ['All', 'the whole team']];
/** The filter untouched: no window and no stat, so the page keeps its own. */
export const NEW_RULE = { tab: '', stat: '', pos: 'C', dir: 'over', value: '' };

/** The typed number ("2.0", "2,0"), or null while the box is empty or not a number: a rule without one filters nothing. */
export function ruleValue(rule) {
  const s = String(rule?.value ?? '').trim().replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}

/** The windows on offer: the recent ones as the table orders them, then this season's. Last season's is left out. */
export function filterTabs(games) {
  const by = new Map();
  for (const g of games || []) for (const s of g.sides || []) for (const t of s.propfinder?.tabs || []) if (!by.has(t.key)) by.set(t.key, t);
  const all = [...by.values()];
  const season = all.filter((t) => t.kind === 'season').sort((a, b) => (Number(b.season) || 0) - (Number(a.season) || 0))[0];
  return [...all.filter((t) => t.kind !== 'season').map((t) => [t.key, t.label]), ...(season ? [[season.key, 'Season']] : [])];
}

/** The columns on offer, by the table's own names ("Goals/G" → Goals). */
export function filterStats(games) {
  const by = new Map();
  for (const g of games || []) for (const s of g.sides || []) for (const [k, l] of s.propfinder?.cols || []) if (!by.has(k)) by.set(k, String(l).replace('/G', ''));
  return [...by];
}

/** What a side's opponent allows on the rule's cell: { value, rank, of } or null when its table has no such cell. */
export function ruleCell(side, rule) {
  const tab = (side?.propfinder?.tabs || []).find((t) => t.key === rule.tab);
  const v = tab?.rows?.[rule.pos]?.[rule.stat];
  return v == null ? null : { value: Number(v), rank: tab.rows[rule.pos].ranks?.[rule.stat] ?? null, of: tab.count ?? null };
}

/**
 * The slate read through the rule:
 * { active, games: the games with a match, each carrying only the matching `sides` (`allSides` = both),
 *   hits: [{ gameId, opp, team, cell }], the furthest past the number first, missing: the defenses without a figure,
 *   closest: the nearest three when nothing matches }. A rule without a window, a stat or a number → every game untouched.
 */
export function filterMatchups(games, rule) {
  const at = rule?.tab && rule?.stat ? ruleValue(rule) : null;
  if (at == null) return { active: false, games: games || [], hits: [], missing: [], closest: [] };
  const under = rule.dir === 'under';
  const order = (a, b) => (under ? a.cell.value - b.cell.value : b.cell.value - a.cell.value) || a.opp.localeCompare(b.opp);
  const hits = []; const missing = []; const read = []; const out = [];
  for (const g of games || []) {
    const sides = (g.sides || []).filter((s) => {
      const cell = ruleCell(s, rule);
      if (!cell) { missing.push(s.opp); return false; }
      const row = { gameId: g.id, opp: s.opp, team: s.team, cell };
      read.push(row);
      // The number itself counts, compared as the table prints it: 1.6 finds a defense at 1.60 (Vincent, 2026-12-29).
      const shown = Number(cell.value.toFixed(2));
      const ok = under ? shown <= at : shown >= at;
      if (ok) hits.push(row);
      return ok;
    });
    if (sides.length) out.push({ ...g, sides, allSides: g.sides });
  }
  return { active: true, games: out, hits: hits.sort(order), missing, closest: hits.length ? [] : read.sort(order).slice(0, 3) };
}

/**
 * A side with everything its rink says of the opponent on one window, for a rink the filter put on it (Vincent,
 * 2026-12-29: "If I select goals last 5, all the rinks, PropFinder tables etc should be aligned ... Only when I use the
 * filters"): the head's verdict off the table's own All row (figure, rank and thirds as printed above the ice), the slots
 * given the most off `linesBy`, and the soft-spot badges of the skaters and the plays. The season's tab keeps the
 * season's slots; a window without a by-line read shows none rather than another window's. No tab → the side as it came.
 */
export function alignSide(side, key) {
  const tab = key ? (side?.propfinder?.tabs || []).find((t) => t.key === key) : null;
  if (!tab) return side;
  const all = tab.rows?.All;
  const newest = Math.max(...side.propfinder.tabs.filter((t) => t.kind === 'season').map((t) => Number(t.season) || 0));
  const lines = tab.kind !== 'season' ? side.linesBy?.[key] || null : Number(tab.season) === newest ? side.lines : null;
  const spots = {};
  const respot = (p) => {
    const s = (spots[p.pos] ??= spotFromTab(tab, p.pos) || false);
    return { ...p, spot: s ? { ...s, tabG: s.tab } : null };
  };
  const plays = (groups) => (groups ? Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, Array.isArray(v) ? v.map(respot) : v])) : groups);
  return {
    ...side, lines, skaters: (side.skaters || []).map(respot), best: plays(side.best), plays: plays(side.plays),
    allows: all ? { gp: all.gp, sog: all.sog, g: all.g, rank: { sog: all.ranks?.sog ?? null, g: all.ranks?.g ?? null }, of: tab.count, span: defenseTabText(tab), table: true } : null,
    linesSpan: tab.kind === 'season' ? null : defenseTabText(tab),
  };
}
