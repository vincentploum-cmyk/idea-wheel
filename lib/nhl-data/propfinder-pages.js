// PropFinder's NHL cheat-sheet pages, kept per slate (Vincent, 2026-12-22, of its cheat-sheet menu: "not just
// zone-matchups... all of them"). Stored before the games so they can be graded; no number on the site reads them yet.
//
//   data/propfinder/pages/<date>/<name>.json (gzipped)   { name, at, date, season, source, rows count, …the page }
//   data/meta/propfinder-pages.json                      the last pull: { at, date, ok, games: { slate, listed }, pages: { name: { rows | error } } }
//
// The routes were seen answering through the probe route on 2026-12-22 (PF_PAGES). Two pages have no route: Volume
// Trends and Period Splits are built here from the players' game rows the pull already holds (the q1… / q2… / q3…
// fields and the attempts). Goalscorer Matchups, Skater Stats and Team Stats are the main pull's own files
// (propfinder-api.js). Line Combinations is the depth charts (projected) and the units leaderboard (who skated together).
//
// This season only (CLAUDE.md): the milestones' game lists lose last season's games, the built pages count this
// regular season's. PropFinder's lists run over two nights, so each is cut to the slate's own games, and a game
// already started when the pull runs is left out: a stored row is always a pre-game row.
import { readJson, writeJson } from '../nhl-store';
import { todayET } from './util';
import { teamAbbr, toiMinutes } from './propfinder-api';

export const PF_PAGES_META = 'data/meta/propfinder-pages.json';
export const pfPagePath = (date, name) => `data/propfinder/pages/${date}/${name}.json`;
export const MILESTONES = ['goals', 'shots', 'points', 'assists', 'saves'];

const list = (v) => (Array.isArray(v) ? v : []);
const must = (v, key) => { if (!Array.isArray(v?.[key])) throw new Error(`no ${key} list in the answer (keys: ${v && typeof v === 'object' ? Object.keys(v).slice(0, 12).join(', ') : 'none'})`); return v; };
const noLinks = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !/^deepLink/.test(k)));

// Line Combinations' units: the route's `type` and the `state` each is answered under, over the season and the last 10.
const UNITS = { forwards: ['F3', '5v5'], pairs: ['D2', '5v5'], powerPlay: ['PP5', '5v4'], penaltyKill: ['PK4', '4v5'] };
// Seconds together: five minutes over a season (4,794 forward lines at one minute, over the route's cap), one over ten games.
const UNIT_WINDOWS = { season: (season) => `minToi=300&season=${season}`, l10: () => 'minToi=60&window=10' };
const depthPlayer = (p) => ({ id: p.id, nhlId: p.reference ?? null, name: p.full_name, depth: p.depth ?? null, status: p.status ?? null });

/** name → { path(season), keep(answer, { inSlate, season }) → the stored body, count(body) }. */
export const PF_PAGES = {
  zoneMatchups: {
    path: () => '/NHL/zone-matchups',
    keep: (a, { inSlate }) => ({ ...a, rows: must(a, 'rows').rows.filter((r) => inSlate(r.gameId, r.gameTimeUtc)) }),
    count: (b) => b.rows.length,
  },
  firstGoalscorer: {
    path: () => '/NHL/first-goal-matchups',
    keep: (a, { inSlate }) => {
      const games = must(a, 'games').games.filter((g) => inSlate(g.gameId, g.gameDate));
      const ids = new Set(games.map((g) => g.gameId));
      const teams = new Set(games.flatMap((g) => [g.home?.teamId, g.away?.teamId]));
      return { ...a, games, players: list(a.players).filter((p) => teams.has(p.teamId)), teams: list(a.teams).filter((t) => teams.has(t.teamId)), odds: list(a.odds).filter((o) => ids.has(o.gameId)).map(noLinks) };
    },
    count: (b) => b.players.length,
  },
  goalieSummary: {
    path: (season) => `/NHL/goalie-season-totals?season=${season}`,
    keep: (a) => { if (!Array.isArray(a)) throw new Error('the answer is not a list'); return { rows: a }; },
    count: (b) => b.rows.length,
  },
  oddsDiscrepancies: {
    path: () => '/NHL/odds/discrepancies',
    keep: (a, { inSlate }) => ({ ...a, rows: must(a, 'rows').rows.filter((r) => inSlate(r.gameId)) }),
    count: (b) => b.rows.length,
  },
  ...Object.fromEntries(MILESTONES.map((category) => [`hitRateMatrix-${category}`, {
    path: () => `/NHL/milestones?category=${category}`,
    keep: (a, { inSlate, season }) => ({ ...a, players: must(a, 'players').players.filter((p) => inSlate(p.gameId, p.eventStart)).map((p) => ({ ...p, games: list(p.games).filter((g) => g.season === season) })) }),
    count: (b) => b.players.length,
  }])),
  'lineCombinations-projected': {
    path: () => '/NHL/depth-charts',
    keep: (a) => {
      if (!Array.isArray(a)) throw new Error('the answer is not a list');
      return { teams: a.map((t) => ({ id: t.id, team: teamAbbr({ code: t.alias }), positions: Object.fromEntries(Object.entries(t.positions || {}).map(([k, v]) => [k, list(v?.players).map(depthPlayer)])) })) };
    },
    count: (b) => b.teams.length,
  },
  ...Object.fromEntries(Object.entries(UNITS).flatMap(([unit, [type, state]]) => Object.entries(UNIT_WINDOWS).map(([w, query]) => [`lineCombinations-${unit}-${w}`, {
    path: (season) => `/NHL/units/leaderboard?type=${type}&state=${state}&limit=2000&${query(season)}`,
    keep: (a) => {
      // The route answers its default (forwards at 5v5) for a filter it does not know: never store that under another name.
      if (must(a, 'units').unitType !== type || a.state !== state) throw new Error(`asked ${type} ${state}, answered ${a.unitType} ${a.state}`);
      return { ...a, units: a.units.map(({ unitKey, ...u }) => u) };
    },
    count: (b) => b.units.length,
  }]))),
};

const isGoalie = (p) => p?.positionGroup === 'G' || String(p?.positionAbbreviation || p?.position || '').toUpperCase() === 'G';
const num = (v) => Number(v) || 0;
const r3 = (v) => Math.round(v * 1000) / 1000;
/** His regular-season games of the season before the slate's date, newest first. */
const gamesBefore = (p, { season, date }) => list(p.stats)
  .filter((g) => g.season === season && g.seasonType === 'REG' && g.gameDate
    && (g.gameDate.slice(0, 10) < date || todayET(new Date(g.gameDate)) < date)) // the Eastern day is never after the UTC one
  .sort((a, b) => Date.parse(b.gameDate) - Date.parse(a.gameDate));

/** A game's figures behind Volume Trends (zero fields are omitted by the API). */
const VOLUME = {
  shots: (g) => num(g.shots),
  attempts: (g) => num(g.iCF ?? num(g.shots) + num(g.missedShots) + num(g.blockedAtt)),
  unblocked: (g) => num(g.iFF ?? num(g.shots) + num(g.missedShots)),
  chances: (g) => num(g.scoringChances),
  highDanger: (g) => num(g.highDangerScoringChances),
  xg: (g) => num(g.individualXg),
  ppShots: (g) => num(g.powerplayShots),
  toi: (g) => toiMinutes(g.totalTimeOnIce),
  ppToi: (g) => toiMinutes(g.powerplayTimeOnIce),
};
const PERIOD = ['Shots', 'MissedShots', 'BlockedAtt', 'IndividualXg', 'Goals', 'Assists', 'Points', 'BlockedShots', 'Hits'];
const WINDOWS = { l5: 5, l10: 10, season: Infinity };

const who = (p) => ({ playerId: p.id, name: p.name, team: teamAbbr(p.team), position: p.positionAbbreviation || p.position || null });
const windowed = (games, read) => Object.fromEntries(Object.entries(WINDOWS).map(([k, n]) => { const g = games.slice(0, n); return [k, { gp: g.length, ...read(g) }]; }));
const mean = (games, f) => r3(games.reduce((s, g) => s + f(g), 0) / games.length);

function built(players, opts, read) {
  const rows = [];
  for (const p of players || []) {
    if (isGoalie(p)) continue;
    const games = gamesBefore(p, opts);
    if (games.length) rows.push({ ...who(p), ...windowed(games, read) });
  }
  return { built: 'from the players’ game rows', rows };
}
/** Per game over the last 5, the last 10 and the season: shots, attempts, chances, xG, minutes. */
export const volumeTrends = (players, opts) => built(players, opts, (games) => Object.fromEntries(Object.entries(VOLUME).map(([k, f]) => [k, mean(games, f)])));
/** Per game in each regulation period over the same windows. */
export const periodSplits = (players, opts) => built(players, opts, (games) => Object.fromEntries([1, 2, 3].map((q) => [`p${q}`, Object.fromEntries(PERIOD.map((f) => [f[0].toLowerCase() + f.slice(1), mean(games, (g) => num(g[`q${q}${f}`]))]))])));

/**
 * Read and store every page for a slate. Each page fails alone (its error on the meta); an empty one never replaces a
 * stored one, and once a game of the slate has started a stored page stays as it was before it. Never throws.
 * `starts`: the slate's start times (NHL.com's schedule).
 */
export async function pullPfPages(date, { get, players, season, starts = [], now = new Date(), source = 'propfinder-api' } = {}) {
  const at = now.toISOString();
  const pages = {};
  try {
    if (date < todayET(now)) return { at, date, ok: false, skipped: 'past date', pages };
    const started = starts.some((s) => Date.parse(s) <= now.getTime());
    const times = new Map();
    let gamesError = null;
    try { for (const g of list(await get('/NHL/upcoming-games'))) if (g?.id && g.gameDate) times.set(g.id, g.gameDate); }
    catch (err) { gamesError = String(err?.message || err); }
    const inSlate = (gameId, time) => {
      const t = time || times.get(gameId);
      return !!t && todayET(new Date(t)) === date && Date.parse(t) > now.getTime();
    };
    const store = async (name, make, count) => {
      try {
        if (started && await readJson(pfPagePath(date, name))) { pages[name] = { kept: true }; return; }
        const body = await make();
        const rows = count(body);
        if (rows) await writeJson(pfPagePath(date, name), { ...body, name, at, date, season, source }, { gzip: true });
        pages[name] = { rows };
      } catch (err) {
        pages[name] = { error: String(err?.message || err) };
        console.error(`[propfinder-pages] ${name} failed:`, err?.message || err);
      }
    };
    for (const [name, page] of Object.entries(PF_PAGES)) await store(name, async () => page.keep(await get(page.path(season)), { inSlate, season }), page.count);
    await store('volumeTrends', async () => volumeTrends(players, { season, date }), (b) => b.rows.length);
    await store('periodSplits', async () => periodSplits(players, { season, date }), (b) => b.rows.length);
    // The slate's games not started yet against the ones PropFinder lists: it leaves the late games off when asked at night.
    const games = { slate: starts.filter((s) => Date.parse(s) > now.getTime()).length, listed: [...times.keys()].filter((id) => inSlate(id)).length };
    const meta = { at, date, games, ok: Object.values(pages).every((p) => !p.error), ...(gamesError ? { gamesError } : {}), pages };
    await writeJson(PF_PAGES_META, meta);
    return meta;
  } catch (err) {
    console.error('[propfinder-pages] pull failed:', err);
    return { at, date, ok: false, error: String(err?.message || err), pages };
  }
}
