/**
 * The Matchups tab's filter (Vincent, 2026-12-29: "I need filters at the top of the matchup tab. For example l5 and over
 * 2.0 goals allowed per game to centers"). A rule reads one cell of the opponent's PropFinder table, the figure printed
 * on the page: { tab: 'l5', stat: 'g', pos: 'C', dir: 'over', value: '2.0' }. Pure; safe in the browser.
 */
export const FILTER_POS = [['C', 'centers'], ['LW', 'left wings'], ['RW', 'right wings'], ['D', 'defensemen'], ['All', 'the whole team']];
export const NEW_RULE = { tab: 'l5', stat: 'g', pos: 'C', dir: 'over', value: '' };
export const MAX_RULES = 3;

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
 * The slate read through the rules, all of which a defense must meet:
 * { active, games: the games with a match, each carrying only the matching `sides` (`allSides` = both), hits: [{ gameId, opp, team, cells }]
 *   the best on the first rule first, missing: the defenses without a figure, closest: the nearest on the first rule when
 *   nothing matches }. No complete rule → every game untouched.
 */
export function filterMatchups(games, rules) {
  const live = (rules || []).map((r) => ({ ...r, at: ruleValue(r) })).filter((r) => r.at != null);
  if (!live.length) return { active: false, rules: [], games: games || [], hits: [], missing: [], closest: [] };
  const order = (a, b) => (live[0].dir === 'under' ? a.cells[0].value - b.cells[0].value : b.cells[0].value - a.cells[0].value) || a.opp.localeCompare(b.opp);
  const hits = []; const missing = []; const read = []; const out = [];
  for (const g of games || []) {
    const sides = (g.sides || []).filter((s) => {
      const cells = live.map((r) => ruleCell(s, r));
      if (cells.some((c) => !c)) { missing.push(s.opp); return false; }
      const row = { gameId: g.id, opp: s.opp, team: s.team, cells };
      read.push(row);
      const ok = live.every((r, i) => (r.dir === 'under' ? cells[i].value < r.at : cells[i].value > r.at));
      if (ok) hits.push(row);
      return ok;
    });
    if (sides.length) out.push({ ...g, sides, allSides: g.sides });
  }
  return { active: true, rules: live, games: out, hits: hits.sort(order), missing, closest: hits.length ? [] : read.sort(order).slice(0, 3) };
}
