// Goalies: the saves a team's goalie makes, from the stored box scores. The game records have carried
// every goalie's line since the first ingest (lib/nhl-data/game.js: shots against, saves, goals
// against, the starter flag, the decision); this module indexes them per season (the rows file
// lib/nhl-data/goalies.js writes), reads each team's goalies and its likely starter tonight, and
// projects the saves — the shots the opponent is expected to take (both teams' shot rates, `shotsAgainst`)
// × his share of them × his save percentage — with the chance of 25 / 30 / 35 saves for the Best bets
// Saves table. Vincent, 2026-10-31: "record the saves as part of the box scores … they should be listed
// as a best bet if it's applicable"; the projection rebuilt on the saves study, 2026-11-08
// (docs/audits/2026-11-08-nhl-saves.md).
// Pure: no store import (the Best bets panel reads the rows this builds).
import { seasonYearOf } from './picks-pure';
import { memoByRows } from '../memo';
import { impliedProb } from '../nfl/odds';

export const GOALIE_ROW_FIELDS = ['date', 'gameId', 'playerId', 'name', 'team', 'opp', 'venue', 'toi', 'sa', 'ga', 'sv', 'starter', 'decision'];
export const goalieRowsPath = (season) => `data/goalie-rows/${season}.json`;
/** The league's save percentage a goalie's own is shrunk toward, and the shots behind it before his own leads. */
export const LEAGUE_SV = 0.9;
export const SV_K = 150;
/**
 * The spread of a starter's saves around the projection: 6.8 saves in every band of it over 2025-26 and 2026-27
 * (the pulled starts make the left tail; 6.1 on the starts he finished). It was 6 × his save % (5.4) until
 * 2026-11-08, which said 25+ at 55% when 47% landed (docs/audits/2026-11-08-nhl-saves.md).
 */
export const SAVES_SD = 6.8;
/** The starter's share of the shots his team allows: relief goalies take the rest (97% in each of three seasons). */
export const STARTER_SHARE = 0.97;
/**
 * The shots a team is expected to allow tonight (`shotsAgainst`): the league's shots a team a game this season,
 * plus `opp` × the opponent's shots-a-game gap to the league and `team` × the team's shots-allowed gap, each
 * this season blended into last season's gap at games / (games + SHOTS_BLEND_K), and `home` shots fewer at
 * home (more on the road). Fitted on 2024-25 and 2025-26's team-games, checked on 2026-27 (the starter's saves
 * off by 5.04 on average, 0.2 a start low); the opponent's side alone, what the board's λ summed mostly
 * carries, scored 5.11 (tools/predictors/saves.py).
 */
export const SAVES_SHOTS_FIT = { opp: 0.89, team: 0.87, home: 0.53 };
/**
 * The second night of a back-to-back (Vincent, 2026-12-20: "Yes"; docs/audits/2026-12-20-b2b.md): a team that played
 * the night before allowed 5.1% more shots this season (team-games, its own other games), and its starter faced 4.9% more
 * and made 5.7% more saves than in his other starts (141 starts), his save percentage the same (0.896). `shotsAgainst`
 * reads × `mult` on those nights; the fit above has no rest term.
 */
export const SAVES_B2B = { mult: 1.05 };
export const SHOTS_BLEND_K = 10;
/** The league's shots a team a game before any stored game (2024-25 to 2026-27 ran 28.3 → 27.4). */
export const LEAGUE_SHOTS = 28;
/**
 * The Saves table's marks (the chance of 25+, 30+, 35+ saves) and the one a play is called on without a book line:
 * 25 since 2026-11-08 (Vincent: "change the fallback to 25"). It was 30, a one-in-five night this season (starters
 * averaged 23.7 saves), so the table almost never called a play without a line; 25+ lands 44% of starts.
 */
export const SAVES_MARKS = [25, 30, 35];
export const SAVES_LEAD = 25;
/** A goalie is a saves play from this chance of SAVES_LEAD saves. */
export const SAVES_FLOOR = 0.5;
/** The team's recent games the likely starter is read from. */
export const STARTER_WINDOW = 10;

/** A game record's goalies as rows (GOALIE_ROW_FIELDS order), the opponent from the other side. */
export function goalieRowsOf(game) {
  const opp = (team) => (team === game.away?.abbrev ? game.home?.abbrev : game.away?.abbrev) || null;
  return (game.goalies || []).map((g) => [game.date, game.id, g.id, g.name, g.team, opp(g.team), g.venue, g.toi ?? 0, g.sa ?? 0, g.ga ?? 0, g.sv ?? 0, g.starter ? 1 : 0, g.decision || null]);
}

/** A row as an object. */
export function goalieRowObj(r) {
  const o = {};
  GOALIE_ROW_FIELDS.forEach((k, i) => { o[k] = r[i]; });
  return o;
}

const r3 = (v) => +Number(v).toFixed(3);
const r1 = (v) => +Number(v).toFixed(1);
const sum = (list, k) => list.reduce((s, r) => s + (Number(r[k]) || 0), 0);

/**
 * Every team's shots for and against a game this season and last, from the stored skater rows (each row's
 * shots on goal; a team's game is its skaters' rows): { teams: { ABBR: { cur: { games, sf, sa }, prev } },
 * league: { cur, prev } } — the league's shots a team a game, null without games. Kept per rows array.
 */
export function teamShotBook(rows, season) {
  return memoByRows(rows, `teamShots|${season}`, () => {
    const by = { cur: {}, prev: {} };
    for (const r of rows || []) {
      if (!r.team || !r.opp || !r.gameId) continue;
      const y = seasonYearOf(r.date);
      const k = y === season ? 'cur' : y === season - 1 ? 'prev' : null;
      if (!k) continue;
      const v = Number(r.sog) || 0;
      const f = ((by[k][r.team] ||= {})[r.gameId] ||= { sf: 0, sa: 0 });
      f.sf += v;
      const a = ((by[k][r.opp] ||= {})[r.gameId] ||= { sf: 0, sa: 0 });
      a.sa += v;
    }
    const teams = {}; const league = {};
    for (const k of ['cur', 'prev']) {
      let sf = 0; let n = 0;
      for (const [abbr, games] of Object.entries(by[k])) {
        const list = Object.values(games);
        const t = { games: list.length, sf: +(sum(list, 'sf') / list.length).toFixed(2), sa: +(sum(list, 'sa') / list.length).toFixed(2) };
        (teams[abbr] ||= { cur: null, prev: null })[k] = t;
        sf += sum(list, 'sf'); n += list.length;
      }
      league[k] = n ? +(sf / n).toFixed(2) : null;
    }
    return { teams, league, season };
  });
}

/**
 * The shots `team` is expected to allow to `opp` tonight, `venue` the team's ('H' / 'A'): SAVES_SHOTS_FIT over
 * the two teams' gaps to the league (`teamShotBook`). A team without a game this season reads last season's gap
 * whole; one without either reads the league's. `b2b`: the team played the night before (× SAVES_B2B.mult). { shots,
 * league, opp: { team, sf, games, prevGames }, team: { team, sa, games, prevGames }, home, b2b } — `sf` / `sa` the blended
 * levels (the league's plus the gap).
 */
export function shotsAgainst(book, team, opp, venue, { b2b = false } = {}) {
  const lg = book?.league?.cur ?? book?.league?.prev ?? LEAGUE_SHOTS;
  const lgPrev = book?.league?.prev ?? lg;
  const gapOf = (abbr, k) => {
    const t = book?.teams?.[abbr] || {};
    const c = t.cur; const p = t.prev;
    const pg = p?.games ? p[k] - lgPrev : 0;
    const gap = c?.games ? ((c[k] - lg) * c.games + pg * SHOTS_BLEND_K) / (c.games + SHOTS_BLEND_K) : pg;
    return { gap, games: c?.games || 0, prevGames: p?.games || 0 };
  };
  const o = gapOf(opp, 'sf'); const t = gapOf(team, 'sa');
  const home = venue === 'H';
  const base = lg + SAVES_SHOTS_FIT.opp * o.gap + SAVES_SHOTS_FIT.team * t.gap + (home ? -1 : 1) * SAVES_SHOTS_FIT.home;
  const shots = b2b ? base * SAVES_B2B.mult : base;
  return {
    shots: r1(shots), league: r1(lg), home, b2b: !!b2b,
    opp: { team: opp, sf: r1(lg + o.gap), games: o.games, prevGames: o.prevGames },
    team: { team, sa: r1(lg + t.gap), games: t.games, prevGames: t.prevGames },
  };
}

/** The read behind `shotsAgainst` in words, for the hovers: "DAL 29.4 shots a game, MTL 30.1 allowed (this season into last), on the road". */
export function shotsAgainstText(sa) {
  if (!sa) return '';
  const g = (x) => (x.games ? `${x.games} game${x.games === 1 ? '' : 's'}${x.prevGames ? ' + last season' : ''}` : x.prevGames ? 'last season' : 'the league’s');
  return `${sa.opp.team} ${sa.opp.sf} shots a game (${g(sa.opp)}), ${sa.team.team} ${sa.team.sa} allowed (${g(sa.team)}), league ${sa.league}, ${sa.home ? 'at home' : 'on the road'}${sa.b2b ? `, ${sa.team.team} on the second night of a back-to-back (×${SAVES_B2B.mult})` : ''}`;
}

/** A goalie's save percentage, his own shrunk toward the league's at shots / (shots + SV_K). */
export const shrunkSv = (sv, sa, league = LEAGUE_SV) => (sa > 0 ? r3((sv + league * SV_K) / (sa + SV_K)) : league);

/**
 * Every team's goalies this season from the rows (objects), the games before `through` (the slate
 * date: a stored game of the same date is tonight's, not a prior): { teams: { ABBR: { goalies: [...],
 * lastGame, games } }, league: { sv, sa, pct } }. Each goalie: id, name, team, gp (appearances), starts,
 * sa, sv, ga, pct (raw), svPct (shrunk), savesPerStart, last (his last appearance), lastStart, l5
 * (his last five starts' saves and shots), startsRecent (starts in the team's last STARTER_WINDOW games).
 * Last season's rows stand in for a team without a game this season (`held`).
 */
export function goalieBook(rows, season, { through = null } = {}) {
  const inSeason = (y) => rows.filter((r) => seasonYearOf(r.date) === y && (!through || r.date < through));
  let use = inSeason(season); let held = false;
  const byTeamCur = new Set(use.map((r) => r.team));
  const prevRows = inSeason(season - 1);
  // A team without a game yet reads last season's goalies.
  const prevTeams = new Set(prevRows.map((r) => r.team).filter((t) => !byTeamCur.has(t)));
  if (prevTeams.size) { use = [...use, ...prevRows.filter((r) => prevTeams.has(r.team))]; held = true; }
  const league = { sv: sum(inSeason(season), 'sv'), sa: sum(inSeason(season), 'sa') };
  const leaguePct = league.sa >= 2000 ? r3(league.sv / league.sa) : LEAGUE_SV;
  const teams = {};
  for (const r of use) {
    const t = (teams[r.team] ||= { team: r.team, games: new Map(), goalies: {}, held: prevTeams.has(r.team) });
    const g = t.games.get(r.gameId) || { gameId: r.gameId, date: r.date, starter: null };
    if (Number(r.starter) === 1) g.starter = r.playerId;
    t.games.set(r.gameId, g);
    const k = (t.goalies[r.playerId] ||= { id: r.playerId, name: r.name, team: r.team, rows: [] });
    k.rows.push(r);
  }
  const out = {};
  for (const [abbr, t] of Object.entries(teams)) {
    const games = [...t.games.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.gameId - b.gameId));
    const recent = games.slice(-STARTER_WINDOW);
    const goalies = Object.values(t.goalies).map((k) => {
      const played = k.rows.filter((r) => Number(r.toi) > 0 || Number(r.sa) > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
      const starts = k.rows.filter((r) => Number(r.starter) === 1).sort((a, b) => (a.date < b.date ? -1 : 1));
      const sa = sum(played, 'sa'); const sv = sum(played, 'sv'); const ga = sum(played, 'ga');
      const l5 = starts.slice(-5);
      return {
        id: k.id, name: k.name, team: abbr, gp: played.length, starts: starts.length, sa, sv, ga,
        pct: sa > 0 ? r3(sv / sa) : null, svPct: shrunkSv(sv, sa, leaguePct),
        savesPerStart: starts.length ? r1(sum(starts, 'sv') / starts.length) : null,
        last: played.length ? played[played.length - 1].date : null, lastStart: starts.length ? starts[starts.length - 1].date : null,
        l5: l5.length ? { starts: l5.length, sv: r1(sum(l5, 'sv') / l5.length), sa: r1(sum(l5, 'sa') / l5.length), pct: sum(l5, 'sa') > 0 ? r3(sum(l5, 'sv') / sum(l5, 'sa')) : null } : null,
        startsRecent: recent.filter((g) => g.starter === k.id).length,
      };
    }).sort((a, b) => b.starts - a.starts || b.gp - a.gp);
    out[abbr] = { team: abbr, goalies, games: games.length, lastGame: games.length ? games[games.length - 1].date : null, lastStarter: games.length ? games[games.length - 1].starter : null, held: t.held };
  }
  return { teams: out, league: { ...league, pct: leaguePct }, season, held };
}

export const dayBefore = (date) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/**
 * The goalie likely in net for `team` on `date`: the one with the most starts in the team's last
 * STARTER_WINDOW games; on the second night of a back-to-back, when he started last night and the
 * team has another goalie who has started this season, the other. { goalie, reason, b2b, other }
 * or null without goalies.
 */
/** Whether the team played the night before `date` (the 2nd night of a back-to-back), off the goalie book's last game. */
export const playedLastNight = (book, team, date) => { const t = book?.teams?.[team]; return !!t?.lastGame && t.lastGame === dayBefore(date); };

export function likelyStarter(book, team, date) {
  const t = book?.teams?.[team];
  if (!t?.goalies?.length) return null;
  const byRecent = [...t.goalies].sort((a, b) => b.startsRecent - a.startsRecent || b.starts - a.starts);
  let goalie = byRecent[0];
  const other = byRecent.find((g) => g.id !== goalie.id && g.starts > 0) || null;
  const b2b = !!t.lastGame && t.lastGame === dayBefore(date);
  let reason = `${goalie.startsRecent} of the team's last ${Math.min(STARTER_WINDOW, t.games)} starts`;
  if (b2b && t.lastStarter === goalie.id && other) { goalie = other; reason = `back to back: ${byRecent[0].name.split(' ').slice(-1)[0]} started last night`; }
  else if (b2b && t.lastStarter === goalie.id) reason += ' · back to back, no other starter on record';
  return { goalie, reason, b2b, other: other && other.id !== goalie.id ? other : byRecent[0].id !== goalie.id ? byRecent[0] : null, held: !!t.held };
}

/** Φ, the standard normal CDF, through erf (Abramowitz–Stegun 7.1.26, good to 1.5e-7). */
export function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + (z >= 0 ? erf : -erf));
}

/** The chance of `k` saves or more around a projection of `lam`: a normal with SAVES_SD. */
export function savesChance(lam, k) {
  return +Math.max(0, Math.min(1, 1 - normalCdf((k - 0.5 - lam) / SAVES_SD))).toFixed(3);
}

/** The saves projected from the shots the team is expected to allow: his share of them × his save percentage. */
export const savesFrom = (shots, svPct) => r1(shots * STARTER_SHARE * svPct);

/**
 * One goalie's row for the Saves table: the shots his team is expected to allow (`shots`, `shotsAgainst`), the
 * share of them he faces (`faced`), his save percentage, the projected saves and the chance of each mark.
 * `shotsFrom` names the shots read; `boardShots` is the board's λ shots summed over the opponent's lineup, shown
 * beside it (it carries the opponent's side and, through each skater's matchup, part of the team's).
 * With the book's saves line on him (`prop`: { line, odds, underOdds, book, books, lines } from
 * PropFinder, lib/nhl-data/goalie-props.js) the row carries the over: `line`, `mark` (o27.5 = 28+),
 * `pLine` his chance of clearing it, `odds` and `implied` the book's price and what it implies, `edge`
 * = pLine − implied — the play is the over when the edge is positive (Vincent, 2026-10-31: "show the
 * edge... I just need over x saves with a %"); without a line the SAVES_LEAD (25) mark stands.
 */
export function savesRow({ team, opp, venue, starter, shots, shotsFrom, boardShots = null, prop = null }) {
  if (!starter?.goalie || shots == null) return null;
  const g = starter.goalie;
  const lam = savesFrom(shots, g.svPct);
  const p = Object.fromEntries(SAVES_MARKS.map((k) => [`p${k}`, savesChance(lam, k)]));
  const row = {
    id: g.id, name: g.name, team, opp, venue, pos: 'G',
    starter: 'likely', reason: starter.reason, b2b: starter.b2b, other: starter.other ? { id: starter.other.id, name: starter.other.name, starts: starter.other.starts } : null,
    starts: g.starts, gp: g.gp, pct: g.pct, svPct: g.svPct, savesPerStart: g.savesPerStart, l5: g.l5, held: !!starter.held,
    shots: r1(shots), faced: r1(shots * STARTER_SHARE), shotsFrom, boardShots: boardShots == null ? null : r1(boardShots), lam, ...p,
    line: null, mark: null, pLine: null, odds: null, underOdds: null, implied: null, edge: null, book: null, books: 0, lines: null,
  };
  if (prop && prop.line != null) {
    const mark = Math.floor(prop.line) + 1;
    const pLine = savesChance(lam, mark);
    const implied = prop.odds != null ? +impliedProb(prop.odds).toFixed(3) : null;
    Object.assign(row, { line: prop.line, mark, pLine, odds: prop.odds ?? null, underOdds: prop.underOdds ?? null, implied, edge: implied == null ? null : +(pLine - implied).toFixed(3), book: prop.book || null, books: prop.books || 0, lines: prop.lines || null });
  }
  return row;
}

/** Whether a row is a saves play: over the book's line with an edge on the price (the chance over SAVES_FLOOR without a price), else SAVES_LEAD saves at SAVES_FLOOR. */
export const isSavesPlay = (r) => (r.line != null ? (r.edge != null ? r.edge > 0 : r.pLine >= SAVES_FLOOR) : r[`p${SAVES_LEAD}`] >= SAVES_FLOOR);

/** The Saves table of a game: the rows by the edge over the book (the projection without a line), a row that is no play marked `under`. */
export function pickSaves(rows) {
  const key = (r) => (r.edge != null ? r.edge : r.line != null ? r.pLine - 0.5 : r[`p${SAVES_LEAD}`] - SAVES_FLOOR);
  return rows.filter(Boolean).map((r) => ({ ...r, under: !isSavesPlay(r) })).sort((a, b) => key(b) - key(a) || b.lam - a.lam);
}

/** A graded row's hit on its play: over the line when the book has one, else SAVES_LEAD saves. Null before the game is stored, false when another goalie played. */
export function savesHit(r, k = null) {
  if (r.actual === undefined || r.actual == null) return null;
  if (r.played === false) return false;
  if (k != null) return r.actual.sv >= k;
  return r.line != null ? r.actual.sv > r.line : r.actual.sv >= SAVES_LEAD;
}

/**
 * A finished game grades the rows: the goalie's own line from the stored game's goalies as `actual`
 * ({ sv, sa, ga, starter }); when another goalie started, `actual` is his line with `played: false` on
 * the row and `startedBy` his name, so the table says the read was on the wrong man.
 */
export function withSavesActuals(rows, goalies) {
  if (!goalies) return rows;
  return rows.map((r) => {
    const own = goalies.find((g) => g.id === r.id);
    if (own && (own.sa > 0 || own.starter)) return { ...r, actual: { sv: own.sv, sa: own.sa, ga: own.ga, starter: !!own.starter } };
    const who = goalies.find((g) => g.team === r.team && g.starter) || goalies.filter((g) => g.team === r.team).sort((a, b) => b.sa - a.sa)[0] || null;
    return { ...r, actual: who ? { sv: who.sv, sa: who.sa, ga: who.ga, starter: !!who.starter } : null, played: false, startedBy: who?.name || null };
  });
}
