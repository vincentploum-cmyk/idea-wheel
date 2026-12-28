// "Who to pick tonight", the first thing on Best bets (Vincent, 2026-12-27: "How do I know who to pick now? Our website is
// not telling me shit"; "I ask you look at matchup and form"): the slate's five likeliest scorers and its five likeliest for
// 3+ shots in the board's own order, each with his last ten, tonight's matchup and what he did in similar ones. No price.
// The order is the chance alone, on purpose: form and the matchup are already in it, and a filter on top picked worse
// (docs/claude/nhl.md, "Who to pick tonight").
import { chanceAt } from './board-reads';

export const TONIGHT = { rows: 5, form: 10, window: 10, minGames: 8, near: 4 };
/** Per list: the board's chance, what counts as a hit, and the figure the opponent's rank is read on. */
export const TONIGHT_STATS = {
  goals: { p: 'p1g', lam: 'lamG', stat: 'g', min: 1, allowed: 'iscf' },
  shots: { p: 'p3', lam: 'lamS', stat: 'sog', min: 3, allowed: 'sog' },
};

const num = (v) => Number(v) || 0;
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : num(a.gameId) - num(b.gameId));

/**
 * What each team allowed a position over its last ten games before a date, ranked over the league (1 = the most):
 * `read(opp, pos, date, key)` → { rank, value, teams, games } or null under eight games. `rows` are this season's.
 */
export function allowedRanks(rows) {
  const books = {};   // pos → opp → [{ date, gameId, sog, iscf }]
  for (const r of rows || []) {
    if (!r?.pos || !r.opp || !r.date) continue;
    const teams = (books[r.pos] ||= {}); const games = (teams[r.opp] ||= new Map());
    const g = games.get(r.gameId) || { date: r.date, gameId: r.gameId, sog: 0, iscf: 0 };
    g.sog += num(r.sog); g.iscf += num(r.iscf);
    games.set(r.gameId, g);
  }
  for (const teams of Object.values(books)) for (const t of Object.keys(teams)) teams[t] = [...teams[t].values()].sort(byDate);
  const cache = new Map();
  const table = (pos, date, key) => {
    const k = `${pos}|${date}|${key}`;
    if (!cache.has(k)) {
      const out = {};
      for (const [t, games] of Object.entries(books[pos] || {})) {
        const past = games.filter((g) => g.date < date).slice(-TONIGHT.window);
        if (past.length >= TONIGHT.minGames) out[t] = { value: past.reduce((s, g) => s + g[key], 0) / past.length, games: past.length };
      }
      cache.set(k, out);
    }
    return cache.get(k);
  };
  return {
    read(opp, pos, date, key) {
      const t = table(pos, date, key); const mine = t[opp];
      if (!mine) return null;
      const all = Object.values(t);
      return { rank: 1 + all.filter((x) => x.value > mine.value).length, value: Math.round(mine.value * 10) / 10, teams: all.length, games: mine.games };
    },
  };
}

/** The nine ranks that count as similar to one: four either side, moved inward at the ends of the league (31st of 32 → 24 to 32). */
export function similarBand(rank, teams, near = TONIGHT.near) {
  const lo = Math.max(1, Math.min(rank - near, teams - 2 * near));
  return [lo, Math.min(teams, lo + 2 * near)];
}

/**
 * His games before a date against defenses like tonight's: opponents that ranked in tonight's band (`similarBand`) in
 * what they allowed the position he played (`key`: 'sog' | 'iscf'), each read over its last ten games as of that night.
 * { matchup, games } — `matchup` null (and no games) when tonight's opponent has under eight games.
 */
export function similarGames(mine, ranks, { opp, pos, date, key }) {
  const matchup = ranks.read(opp, pos, date, key);
  if (!matchup) return { matchup: null, games: [] };
  const [lo, hi] = similarBand(matchup.rank, matchup.teams);
  const games = [];
  for (const r of mine || []) {
    if (!(r.date < date)) continue;
    const k = ranks.read(r.opp, r.pos, r.date, key);
    if (k && k.rank >= lo && k.rank <= hi) games.push({ ...r, oppRank: k.rank });
  }
  return { matchup, games };
}

/** One skater's case beside his chance: his last ten, tonight's matchup, and his games against opponents ranked within four places of tonight's. */
export function caseFor(c, rows, ranks, date, kind) {
  const S = TONIGHT_STATS[kind];
  const mine = (rows || []).filter((r) => r.date < date).sort(byDate);
  const hit = (r) => num(r[S.stat]) >= S.min;
  const ten = mine.slice(-TONIGHT.form);
  const { matchup, games: near } = similarGames(mine, ranks, { opp: c.opp, pos: c.pos, date, key: S.allowed });
  return {
    form: ten.length ? { hits: ten.filter(hit).length, games: ten.length, last: ten.map((r) => num(r[S.stat])) } : null,
    matchup,
    similar: near.length ? { hits: near.filter(hit).length, games: near.length, last: near.slice(-6).map((r) => ({ date: r.date, opp: r.opp, v: num(r[S.stat]) })) } : null,
  };
}

/** The slate's two lists. `fits` is the board's calibration (5+ shots is read through it, as on the player card); `cur` is this season's rows by player id, `curRows` all of them (seasonSplit). */
export function tonightPicks(cands, { cur = {}, curRows = [], date, fits = null }) {
  const ranks = allowedRanks(curRows);
  const list = (kind) => {
    const S = TONIGHT_STATS[kind];
    return (cands || [])
      .filter((c) => c && c[S.p] != null)
      .sort((a, b) => b[S.p] - a[S.p] || num(b[S.lam]) - num(a[S.lam]))
      .slice(0, TONIGHT.rows)
      .map((c) => ({ ...c, p5: chanceAt(fits, 'sog', num(c.lamS), 5, c.p4 ?? null), case: caseFor(c, cur[c.id], ranks, date, kind) }));
  };
  return { goals: list('goals'), shots: list('shots') };
}
