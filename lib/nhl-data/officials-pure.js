// The "PP" mark beside a team on Matchups (Vincent, 2027-01-02: "Just put a pp symbol next to the teams in case it's strong
// for 4+ pps"): a team whose power plays tonight are forecast at PP_MARK or more from both teams' rates and the two referees.
// Teams alone do not find these games: marking the top tenth of every month by the teams' rates, 30% got 4+, like everyone;
// with the referees 41%, better in each month (654 games of 2026-27; docs/claude/nhl.md). So no referees, no mark.
// Pure, no store import.
import { ST } from './special-teams';

/** The expected count that carries the mark: 39% of such teams got 4+ against 30% of all (since Nov 21: 38% against 25%). */
export const PP_MARK = 3.1;
/** Power plays before a referee's own rate counts half. */
export const REF_K = 40;
/** Games each team needs first. */
const MIN_GP = 5;

const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;

/**
 * The season's book from `games` ({ id: [date, away, home, awayPP, homePP, [referees]] }), the games before `date` only:
 * every team's power plays drawn and given, the league's rate on the season and over each team's last ten, and every
 * referee's calls against what the teams in his games were forecast to get (so a busy pair of teams is not his doing).
 */
export function ppBook(games, date) {
  const teams = {}; const refs = {}; const total = { n: 0, pp: 0 };
  const book = { teams, refs, total, now: null };
  const byDate = {};
  for (const g of Object.values(games)) if (g[0] < date) (byDate[g[0]] ||= []).push(g);
  const team = (t) => (teams[t] ||= { gp: 0, drawn: 0, given: 0, last: [] });
  for (const day of Object.keys(byDate).sort()) {
    // A day's games are all forecast from the days before it.
    const said = byDate[day].map(([, a, h]) => (teamsCount(book, a, h) ?? ST.league.ppo) + (teamsCount(book, h, a) ?? ST.league.ppo));
    byDate[day].forEach(([, a, h, pa, ph, names], i) => {
      for (const name of names || []) { const r = (refs[name] ||= { gp: 0, said: 0, got: 0 }); r.gp += 1; r.said += said[i]; r.got += pa + ph; }
      for (const [t, f, g] of [[a, pa, ph], [h, ph, pa]]) { const x = team(t); x.gp += 1; x.drawn += f; x.given += g; x.last.push(f); if (x.last.length > 10) x.last.shift(); total.n += 1; total.pp += f; }
    });
    book.now = total.n >= 60 ? mean(Object.values(teams).map((t) => mean(t.last))) : null;
  }
  return book;
}

/** The power plays `team` should get against `opp` from the two teams alone: specialTeamsRead's formula, off the stored counts. */
function teamsCount(book, team, opp) {
  const { total, now } = book;
  const season = now == null ? ST.league.ppo : total.pp / total.n;
  const ratio = (sum, gp) => { const w = gp / (gp + ST.K); return gp ? w * (sum / gp / season) + 1 - w : 1; };
  const t = book.teams[team]; const o = book.teams[opp];
  return (now ?? ST.league.ppo) * ratio(t?.drawn, t?.gp || 0) ** ST.elasticity.drawn * ratio(o?.given, o?.gp || 0) ** ST.elasticity.opponentGives;
}

/** What a referee's calls are to the teams' own forecast, shrunk toward 1; 1 for one not seen. */
export const refFactor = (book, name) => { const r = book.refs[name]; return r ? (r.got + REF_K) / (r.said + REF_K) : 1; };

/** A referee from this far over / under the teams' own forecast calls a lot / few: about the quarter of them at each end. */
export const REF_EDGE = 0.05;

/** The game's referees for its head: { name, gp, rate (power plays a team in his games), tone, word } each, [] until named. */
export const refereesRead = (book, names) => (names || []).map((name) => {
  const r = book?.refs[name]; const f = book ? refFactor(book, name) - 1 : 0;
  const edge = Math.abs(f) < REF_EDGE ? 0 : Math.sign(f);
  return { name, gp: r?.gp || 0, rate: r ? +(r.got / r.gp / 2).toFixed(1) : null, tone: edge > 0 ? 'is-soft' : edge < 0 ? 'is-tough' : '', word: edge > 0 ? 'calls a lot' : edge < 0 ? 'calls few' : null };
});

/** Tonight's read for one team: { expected, strong, title }, null without the referees or before five games each. */
export function ppMark(book, team, opp, referees) {
  if (!book || !referees?.length) return null;
  if (Math.min(book.teams[team]?.gp || 0, book.teams[opp]?.gp || 0) < MIN_GP) return null;
  const expected = teamsCount(book, team, opp) * mean(referees.map((n) => refFactor(book, n)));
  const f1 = (v) => v.toFixed(1);
  const called = referees.map((n) => { const r = book.refs[n]; return r ? `${n} (${f1(r.got / r.gp / 2)} a team over ${r.gp} games)` : n; }).join(' and ');
  const t = book.teams[team]; const o = book.teams[opp];
  const title = `Good chance of 4+ power plays for ${team}: about ${f1(expected)} expected, the league gets ${f1(book.now ?? ST.league.ppo)}. ${team} draws ${f1(t.drawn / t.gp)} a game, ${opp} gives up ${f1(o.given / o.gp)}; referees ${called}. Teams marked like this got 4+ in 39% of their games, all teams 30%.`;
  return { expected: +expected.toFixed(2), strong: expected >= PP_MARK, title };
}

/** The two referees on a right rail; [] until they are named. */
export const refereesOf = (rail) => (rail?.gameInfo?.referees || []).map((r) => r?.fullName?.default).filter(Boolean);

/** A finished game's row for the book off its right rail, null when it has no power-play line. */
export function officialsRow(game, rail) {
  const s = (rail?.teamGameStats || []).find((x) => x.category === 'powerPlay');
  const n = (v) => (/^\d+\/\d+$/.test(String(v)) ? Number(String(v).split('/')[1]) : null);
  const a = n(s?.awayValue); const h = n(s?.homeValue);
  return a == null || h == null ? null : [game.date, game.away, game.home, a, h, refereesOf(rail)];
}
