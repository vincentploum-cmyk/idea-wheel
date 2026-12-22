// The two watch tags on Best bets and the rinks (Vincent, 2026-12-22: "yes, build both tags"), read off PropFinder's
// per-game logs, never a book's price. They move no number: they mark two situations the board has misread this season,
// and the History tab grades them from the day they went live (docs/claude/nhl.md, "Low xG and PP boost").
//   Low xG    his expected goals a game sit under 66% of our goals read: 305 scored on 352 expected (10-20 to 12-21).
//   PP boost  a power-play regular (1.5+ minutes a game) with teammates who take 20%+ of the unit's time out tonight:
//             2.23 shots on 2.05 expected over 236 games, the cutoffs picked after seeing them.
// Pure: the page's badges read the words here.
import { normName } from './model-key';

export const TAGS = {
  minGames: 5,          // no tag before his fifth game this season (the board has no read of him either)
  prior: 5,             // games of the league's average his own are read with
  xgPrior: { F: 0.2106, D: 0.0703 }, ppPrior: { F: 1.628, D: 0.873 }, // a skater-game, this season to 12-21
  lowXg: 0.66,          // expected goals a game over the board's goals read
  showGoal: 0.2,        // the badge shows from a 20% chance to score; every tagged skater is graded
  ppMinutes: 1.5, ppOut: 0.2, teamGames: 10,
  minDressed: 16,       // of 18: under it the lineup is too thin to say who is out
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r3 = (v) => Math.round(v * 1000) / 1000;

const surname = (n) => normName(n).split(' ').slice(-1)[0];

/**
 * A finder over PropFinder's skaters of one team: the exact name, else the one skater with the surname and first
 * letter ("Matt" / "Matthew", a bare surname from a lines tweet).
 */
function finder(skaters) {
  const exact = new Map(skaters.map((s) => [normName(s.name), s]));
  return (name) => {
    const n = normName(name);
    if (exact.has(n)) return exact.get(n);
    const bare = !n.includes(' ');
    const hits = skaters.filter((s) => surname(s.name) === surname(n) && (bare || normName(s.name)[0] === n[0]));
    return hits.length === 1 ? hits[0] : null;
  };
}

const rate = (mean, n, prior) => (mean * n + TAGS.prior * prior) / (n + TAGS.prior);

/**
 * The tags of one side: `team` is its tagLogs entry, `dressed` the names in tonight's lineup. Returns
 * (skater { name, goals }) → { lowXg, ppBoost } | null, `goals` the study's goals read (λ).
 */
export function sideTagger(team, dressed) {
  if (!team?.skaters?.length) return () => null;
  const find = finder(team.skaters);
  const inn = new Set((dressed || []).map(find).filter(Boolean));
  // A regular whose surname is in the lineup under a first name we could not tie to him is not called out.
  const loose = new Set((dressed || []).filter((n) => !find(n)).map(surname));
  const out = inn.size >= TAGS.minDressed
    ? team.skaters.filter((s) => s.share > 0 && !inn.has(s) && !loose.has(surname(s.name))).sort((a, b) => b.share - a.share)
    : [];
  const gone = out.reduce((a, s) => a + s.share, 0);
  return ({ name, goals }) => {
    const s = find(name);
    if (!s || s.n < TAGS.minGames) return null;
    const k = s.d ? 'D' : 'F';
    const xg = rate(s.xg, s.n, TAGS.xgPrior[k]);
    const pp = rate(s.pp, s.n, TAGS.ppPrior[k]);
    const lowXg = goals > 0 && xg / goals < TAGS.lowXg ? { xg: r3(xg), read: r3(goals), ratio: r3(xg / goals) } : null;
    const ppBoost = pp >= TAGS.ppMinutes && gone >= TAGS.ppOut ? { min: r3(pp), open: r3(gone), out: out.filter((o) => o.share >= 0.05).map((o) => o.name) } : null;
    return lowXg || ppBoost ? { ...(lowXg ? { lowXg } : {}), ...(ppBoost ? { ppBoost } : {}) } : null;
  };
}

const pct = (v) => `${Math.round(v * 100)}%`;

/** The badge for a skater on `stat` ('g' → Low xG, 'sog' → PP boost): { text, tone, title } or null. `p1g` = his chance to score. */
export function tagBadge(tags, stat, p1g = null) {
  if (stat === 'g') {
    const t = tags?.lowXg;
    if (!t || !(p1g >= TAGS.showGoal)) return null;
    return { text: 'Low xG', tone: 'is-mid', title: `Low xG: ${t.xg.toFixed(2)} expected goals a game vs our ${t.read.toFixed(2)} read (${pct(t.ratio)}). Players under ${pct(TAGS.lowXg)} have scored less than we expected this season. A tag only; his chance is unchanged` };
  }
  const t = tags?.ppBoost;
  if (stat !== 'sog' || !t) return null;
  const who = t.out.length ? `${t.out.join(', ')} out: ` : '';
  return { text: 'PP boost', tone: 'is-soft', title: `PP boost: ${who}${pct(t.open)} of the team’s power-play time is open, and he plays ${t.min.toFixed(1)} power-play minutes a game. Players like this have taken more shots than we expected this season. A tag only; his chance is unchanged` };
}

/**
 * The stored rows of the games to grade → each tag beside the rest of the board: expected (the board's λ added up)
 * against actual, and the chance said against landed (1+ goal, 3+ shots). `rows`: [{ lamS, lamG, p3, p1g, tags, sog, g, date }].
 */
export function tagReport(rows) {
  if (!rows?.length) return null;
  const line = (list, lam, stat, p, min) => {
    const n = list.length;
    const expected = list.reduce((a, r) => a + num(r[lam]), 0); const actual = list.reduce((a, r) => a + num(r[stat]), 0);
    const priced = list.filter((r) => r[p] != null);
    return {
      n, expected: Math.round(expected * 10) / 10, actual, ratio: expected > 0 ? r3(actual / expected) : null,
      said: priced.length ? r3(priced.reduce((a, r) => a + r[p], 0) / priced.length) : null, hit: priced.length ? r3(priced.filter((r) => num(r[stat]) >= min).length / priced.length) : null,
    };
  };
  const dates = rows.map((r) => r.date).sort();
  const of = (key, label, ...args) => ({ key, label, market: args[1] === 'g' ? '1+ goal' : '3+ shots', unit: args[1] === 'g' ? 'goals' : 'shots', tagged: line(rows.filter((r) => r.tags?.[key]), ...args), rest: line(rows.filter((r) => !r.tags?.[key]), ...args) });
  return { from: dates[0], to: dates[dates.length - 1], tags: [of('lowXg', 'Low xG', 'lamG', 'g', 'p1g', 1), of('ppBoost', 'PP boost', 'lamS', 'sog', 'p3', 3)] };
}
