// The watch tags on Best bets and the rinks. The first two (Vincent, 2026-12-22: "yes, build both tags"), read off PropFinder's
// per-game logs, never a book's price. They move no number: they mark two situations the board has misread this season,
// and the History tab grades them from the day they went live (docs/claude/nhl.md, "Low xG and PP boost").
//   Low xG    his expected goals a game sit under 66% of our goals read: 305 scored on 352 expected (10-20 to 12-21).
//   PP boost  a power-play regular (1.5+ minutes a game) with teammates who take 20%+ of the unit's time out tonight:
//             2.23 shots on 2.05 expected over 236 games, the cutoffs picked after seeing them.
// And his spot tonight against his recent games (Vincent, 2026-12-22: "tagging players that are upgraded / downgraded
// from lines ... or added to the pp or removed from the pp"), off the posted lines and RotoWire's units:
//   Line up / Line down   0.75 of a line or more off the average line of his last five games
//   PP up                 posted on the first unit, on the ice for under 45% of its power-play time in his last five games
//   PP down               posted on the second after 50%+, or on neither after 20%+ (what he played, never an old posted unit)
// New linemates (Vincent, 2026-12-22) is the one that moves a number: x1.10 goals (NEW_MATES in picks-pure.js).
// Pure: the page's badges read the words here.
import { normName } from './model-key';
import { ppUnitOf } from './pp-units';
import { NEW_MATES } from './picks-pure';

export const TAGS = {
  minGames: 5,          // no tag before his fifth game this season (the board has no read of him either)
  prior: 5,             // games of the league's average his own are read with
  xgPrior: { F: 0.2106, D: 0.0703 }, ppPrior: { F: 1.628, D: 0.873 }, // a skater-game, this season to 12-21
  lowXg: 0.66,          // expected goals a game over the board's goals read
  showGoal: 0.2,        // the badge shows from a 20% chance to score; every tagged skater is graded
  ppMinutes: 1.5, ppOut: 0.2, teamGames: 10,
  minDressed: 16,       // of 18: under it the lineup is too thin to say who is out
  move: 0.75, moveGames: 5, moveLong: 10,   // lines off his last five games' average (last ten beside it)
  ppUpUnder: 0.45, ppDownOver: 0.5, ppOffOver: 0.2, ppGames: 3,   // his share of the team's power-play time, his last five games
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

const r1 = (v) => Math.round(v * 10) / 10;
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/**
 * His line and power-play unit tonight against his recent games: { lineUp | lineDown: { now, last5, last10 },
 * ppUp | ppDown: { now, was } } or null. `line` tonight's, `rows` his games this season before tonight (date order),
 * `unit` tonight's unit (1, 2, 0 for neither, null when none are posted), `ppOn` the share of his team's power-play
 * time he was on the ice for in his last five games (tagLogs), null when unknown.
 */
export function moveTags({ line = null, rows = [], unit = null, ppOn = null }) {
  const out = {};
  const now = Math.round(Number(line));
  const lines = rows.map((r) => Math.round(Number(r?.line))).filter((n) => n >= 1);
  if (now >= 1 && lines.length >= TAGS.moveGames) {
    const last5 = avg(lines.slice(-TAGS.moveGames));
    if (Math.abs(last5 - now) >= TAGS.move) out[last5 > now ? 'lineUp' : 'lineDown'] = { now, last5: r1(last5), last10: r1(avg(lines.slice(-TAGS.moveLong))) };
  }
  if (unit != null && ppOn != null) {
    if (unit === 1 && ppOn < TAGS.ppUpUnder) out.ppUp = { now: unit, was: ppOn };
    if (unit !== 1 && ppOn > (unit === 2 ? TAGS.ppDownOver : TAGS.ppOffOver)) out.ppDown = { now: unit, was: ppOn };
  }
  return Object.keys(out).length ? out : null;
}

/** { newMates: { share } } for a forward whose goals take the new linemates bump (`share` from matesShare, null for anyone else), else {}. */
export const matesTag = (share) => (share != null && share <= NEW_MATES.share ? { newMates: { share: r3(share) } } : {});

/** His share of the team's power-play time over his last five games, off the team's tagLogs entry; null when unknown. */
export function ppShares(team) {
  const find = finder(team?.skaters || []);
  return (name) => find(name)?.ppOn ?? null;
}

/** Tonight's unit of a skater on a RotoWire team read: 1, 2, 0 for neither, null when no units are posted. */
export const unitTonight = (teamRead, name) => (teamRead?.pp1?.length ? ppUnitOf(teamRead, name) || 0 : null);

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

const UNIT = { 0: 'off the power play', 1: 'on the first power-play unit', 2: 'on the second power-play unit' };

/** Every badge for a skater on `stat`: his line and power-play moves (both stats), then tagBadge's. */
export function tagBadges(tags, stat, p1g = null) {
  if (!tags || !['g', 'sog'].includes(stat)) return [];
  const out = [];
  const line = tags.lineUp || tags.lineDown;
  if (line) {
    const up = !!tags.lineUp;
    const counted = stat === 'sog' ? 'Tonight’s line is already in his shots number.' : 'His goals number moves only for a forward two or more lines above his usual line.';
    out.push({ text: up ? 'Line up' : 'Line down', tone: up ? 'is-soft' : 'is-tough', title: `${up ? 'Line up' : 'Line down'}: on line ${line.now} tonight. His last 5 games averaged line ${line.last5.toFixed(1)}, his last 10 line ${line.last10.toFixed(1)}. ${counted}` });
  }
  const pp = tags.ppUp || tags.ppDown;
  if (pp) {
    const up = !!tags.ppUp;
    out.push({ text: up ? 'PP up' : 'PP down', tone: up ? 'is-soft' : 'is-tough', title: `${up ? 'PP up' : 'PP down'}: ${UNIT[pp.now]} tonight. In his last 5 games he was on the ice for ${pct(pp.was)} of the team’s power-play time. ${stat === 'sog' ? 'His shots number counts the unit only for a first-unit defenseman.' : 'The move is not in his goals number.'}` });
  }
  if (stat === 'g' && tags.newMates) {
    out.push({ text: 'New linemates', tone: 'is-soft', title: `New linemates: ${tags.newMates.share > 0 ? `tonight’s two linemates were on his line for only ${pct(tags.newMates.share)} of his last 5 games` : 'neither of tonight’s linemates was on his line in his last 5 games'}. Forwards like this have scored more than we expected this season, so his goals number is up ${Math.round((NEW_MATES.bump - 1) * 100)}%` });
  }
  const own = tagBadge(tags, stat, p1g);
  return own ? [...out, own] : out;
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
  return { from: dates[0], to: dates[dates.length - 1], tags: [
    of('lowXg', 'Low xG', 'lamG', 'g', 'p1g', 1), of('ppBoost', 'PP boost', 'lamS', 'sog', 'p3', 3),
    ...[['lineUp', 'Line up'], ['lineDown', 'Line down'], ['ppUp', 'PP up'], ['ppDown', 'PP down']].flatMap(([k, label]) => [of(k, label, 'lamS', 'sog', 'p3', 3), of(k, label, 'lamG', 'g', 'p1g', 1)]),
    of('newMates', 'New linemates', 'lamG', 'g', 'p1g', 1),
  ] };
}
