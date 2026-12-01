import { describe, expect, test } from '@jest/globals';
import { parseSummary, parseScoreboard, tdScorer } from '../lib/nfl/espn';
import summary from './fixtures/espn-nfl-summary.json';

describe('ESPN NFL feeds', () => {
  test('a finished game’s box score: lines per player, touchdowns summed, the first scorer', () => {
    const g = parseSummary(summary);
    expect(g).toMatchObject({ id: '401872995', away: 'SEA', home: 'DEN', final: true, awayScore: 14, homeScore: 17 });
    const darnold = g.players.find((p) => p.name === 'Sam Darnold');
    expect(darnold).toMatchObject({ team: 'SEA', passCmp: 27, passAtt: 51, passYds: 278, passTd: 0, passInt: 2, espnId: '3912547' });
    const jsn = g.players.find((p) => p.name === 'Jaxon Smith-Njigba');
    expect(jsn).toMatchObject({ rec: 12, recYds: 134, recTd: 0, tgt: 16, recLong: 32, td: 0, rushRecYds: 134 });
    expect(g.firstTd).toEqual({ name: 'J.K. Dobbins', team: 'DEN' });
    const dobbins = g.players.find((p) => p.name === 'J.K. Dobbins');
    expect(dobbins).toMatchObject({ rushTd: 1, td: 1, firstTd: 1 });
    expect(g.players.filter((p) => p.td > 0).map((p) => p.name).sort()).toEqual(['George Holani', 'J.K. Dobbins', 'RJ Harvey']);
    // The first-half touchdowns from the scoring plays' periods (2026-11-01): Dobbins and Harvey in the 2nd, Holani in the 4th.
    const h1 = (p) => (p.h1RushTd || 0) + (p.h1RecTd || 0);
    expect(g.players.filter((p) => h1(p) > 0).map((p) => p.name).sort()).toEqual(['J.K. Dobbins', 'RJ Harvey']);
    expect(h1(g.players.find((p) => p.name === 'George Holani'))).toBe(0);
    expect(h1(darnold)).toBe(0);
  });
  test('scoring-play text', () => {
    expect(tdScorer('J.K. Dobbins 4 Yd Rush (Wil Lutz Kick)')).toBe('J.K. Dobbins');
    expect(tdScorer('Jaxon Smith-Njigba 12 Yd pass from Sam Darnold (Jason Myers Kick)')).toBe('Jaxon Smith-Njigba');
    expect(tdScorer('')).toBeNull();
  });
  test('the scoreboard: games with venue, state and odds', () => {
    const j = { season: { year: 2026, type: 2 }, week: { number: 7, teamsOnBye: [{ abbreviation: 'CIN' }] }, events: [
      { id: '1', date: '2026-10-25T17:00Z', status: { type: { state: 'pre', completed: false, shortDetail: '10/25 - 1:00 PM EDT' } }, competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: 'KC' }, score: '0' }, { homeAway: 'away', team: { abbreviation: 'BUF' }, score: '0' }], odds: [{ details: 'KC -2.5', overUnder: 48.5 }] }] },
      { id: '2', date: '2026-10-23T00:15Z', status: { type: { state: 'post', completed: true, shortDetail: 'Final' } }, competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: 'WSH' }, score: '21' }, { homeAway: 'away', team: { abbreviation: 'DAL' }, score: '24' }] }] },
    ] };
    const s = parseScoreboard(j);
    expect(s).toMatchObject({ season: 2026, week: 7, byes: ['CIN'] });
    expect(s.games.map((g) => g.id)).toEqual(['2', '1']);
    expect(s.games[1]).toMatchObject({ away: 'BUF', home: 'KC', state: 'pre', final: false, awayScore: null, odds: { spread: 'KC -2.5', total: 48.5 } });
    expect(s.games[0]).toMatchObject({ away: 'DAL', home: 'WSH', final: true, awayScore: 24, homeScore: 21 });
  });
});

// Box-score and scoring-play shapes ESPN sends for defensive and return scores (2026 weeks 1 and 12).
const boxBlock = (name, keys, athletes) => ({ name, keys, athletes: athletes.map(([id, displayName, stats]) => ({ athlete: { id, displayName }, stats })) });
const summaryOf = (blocks, scoringPlays) => ({
  header: { id: '9', competitions: [{ status: { type: { completed: true, state: 'post' } }, competitors: [{ homeAway: 'home', team: { abbreviation: 'PIT' }, score: '14' }, { homeAway: 'away', team: { abbreviation: 'DEN' }, score: '0' }] }] },
  boxscore: { players: [{ team: { abbreviation: 'PIT' }, statistics: blocks }] },
  scoringPlays,
});

describe('ESPN NFL summaries: defensive and return touchdowns', () => {
  test('the first touchdown counts when the play’s own type is not TD (a fumble recovered in the end zone)', () => {
    const g = parseSummary(summaryOf([
      boxBlock('defensive', ['totalTackles', 'soloTackles', 'sacks', 'defensiveTouchdowns'], [['1', 'T.J. Watt', ['4', '3', '1', '1']]]),
      boxBlock('receiving', ['receptions', 'receivingYards', 'receivingTouchdowns'], [['2', 'DK Metcalf', ['5', '80', '1']]]),
    ], [
      { type: { abbreviation: 'SFOP' }, scoringType: { abbreviation: 'TD' }, text: 'T.J. Watt Fumble Recovery in End Zone (Chris Boswell Kick)', team: { abbreviation: 'PIT' }, period: { number: 1 } },
      { type: { abbreviation: 'TD' }, scoringType: { abbreviation: 'TD' }, text: 'DK Metcalf 22 Yd pass from Mason Rudolph (Chris Boswell Kick)', team: { abbreviation: 'PIT' }, period: { number: 1 } },
    ]));
    expect(g.firstTd).toEqual({ name: 'T.J. Watt', team: 'PIT' });
    const of = (name) => g.players.find((p) => p.name === name);
    expect(of('T.J. Watt')).toMatchObject({ firstTd: 1, retTd: 1, td: 1 });
    expect(of('DK Metcalf')).toMatchObject({ firstTd: 0, q1RecTd: 1, td: 1 });
  });

  test('one return touchdown is one: the defensive block repeats the interception and kick-return blocks', () => {
    const g = parseSummary(summaryOf([
      boxBlock('defensive', ['totalTackles', 'soloTackles', 'sacks', 'defensiveTouchdowns'], [['1', 'Jalen Ramsey', ['3', '2', '0', '1']], ['2', 'Myles Price', ['0', '0', '0', '1']], ['4', 'Kenny Moore II', ['2', '2', '0', '1']]]),
      boxBlock('interceptions', ['interceptions', 'interceptionYards', 'interceptionTouchdowns'], [['1', 'Jalen Ramsey', ['1', '36', '1']]]),
      boxBlock('kickReturns', ['kickReturns', 'kickReturnYards', 'kickReturnTouchdowns'], [['2', 'Myles Price', ['2', '120', '1']]]),
      boxBlock('puntReturns', ['puntReturns', 'puntReturnYards', 'puntReturnTouchdowns'], [['3', 'Xavier Gipson', ['1', '70', '1']]]),
    ], []));
    for (const name of ['Jalen Ramsey', 'Myles Price', 'Xavier Gipson', 'Kenny Moore II']) expect(g.players.find((p) => p.name === name)).toMatchObject({ retTd: 1, td: 1 });
    expect(g.players[0]).not.toHaveProperty('defTd');
  });
});
