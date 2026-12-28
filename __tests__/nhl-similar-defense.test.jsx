/** The player card's "Similar defense" box (Vincent, 2026-12-28): his games this season against defenses like tonight's. */
import { similarDefense } from '@/lib/nhl-data/similar-defense';
import { similarBand } from '@/lib/nhl-data/tonight-picks-pure';
import { similarFor, overSimilar, similarRange, graphGames } from '@/components/nhl/PlayerCard';

// Fourteen teams, each allowing its own number of shots to centers every night of twelve; T01 the most, T14 the fewest.
const day = (n) => `2026-11-${String(n).padStart(2, '0')}`;
const teams = Array.from({ length: 14 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`);
const league = [];
for (let n = 1; n <= 12; n += 1) teams.forEach((opp, i) => league.push({ playerId: 500 + i, pos: 'C', opp, date: day(n), gameId: n * 100 + i, sog: 20 - i, iscf: 5 + i, g: 0 }));
// He played T01, T05, T09 and T14 after that, a game against T01 last season and one on tonight's own date.
const his = [['T01', 13, 6, 1], ['T05', 14, 4, 0], ['T09', 15, 3, 0], ['T14', 16, 1, 0], ['T02', 20, 9, 2]].map(([opp, n, sog, g]) => ({ playerId: 1, pos: 'C', line: 1, opp, venue: 'H', date: day(n), gameId: 9000 + n, sog, iscf: 1, g, a: 0, toi: 18, sp1: sog, sp2: 0, sp3: 0 }));
const old = { ...his[0], date: '2026-03-01', gameId: 1 };
const rows = [...league, ...his, old]; const mine = rows.filter((r) => r.playerId === 1);
const read = (opp) => similarDefense(rows, mine, { opp, pos: 'C', venue: 'A', date: day(20) });

test('only this season, before the date, in the nine ranks nearest to tonight’s opponent', () => {
  const s = read('T03').shots;
  expect(s).toMatchObject({ rank: 3, teams: 14, band: [1, 9], opp: 'T03', pos: 'C' });
  expect(s.games.map((g) => [g.opp, g.oppRank])).toEqual([['T01', 1], ['T05', 5], ['T09', 9]]);
  expect(s.hits.shots[2.5].season).toMatchObject({ hits: 3, gp: 3 });
  expect(s.hits.goals[0.5].season).toMatchObject({ hits: 1, gp: 3 });
  expect(similarRange(s)).toBe('1st to 9th');
});

test('goals read the chances allowed, ranked the other way round here; no read without an opponent', () => {
  expect(read('T03').goals.rank).toBe(12);
  expect(read('T03').goals.games.map((g) => g.opp)).toEqual(['T01', 'T05', 'T09']);
  expect(read('T13').shots.games.map((g) => g.opp)).toEqual(['T09', 'T14']);
  expect([similarBand(8, 32), similarBand(31, 32), similarBand(2, 32), similarBand(2, 3)]).toEqual([[4, 12], [24, 32], [1, 9], [1, 3]]);
  expect(read('ZZZ')).toEqual({ shots: null, goals: null });
  expect(similarDefense(rows, mine, { opp: null, pos: 'C', date: day(20) })).toBeNull();
});

test('the card reads the set of its market, and its graph draws those games alone', () => {
  const p = { games: mine, last: his[4], stats: {}, hits: {}, similar: read('T03') };
  expect(similarFor(p, 'shots')).toBe(p.similar.shots);
  expect(['goals', 'points', 'assists'].map((m) => similarFor(p, m))).toEqual([p.similar.goals, p.similar.goals, p.similar.goals]);
  expect(similarFor(p, 'hits')).toBeNull();
  expect(graphGames(overSimilar(p, p.similar.shots), 'season', 'A').map((g) => g.opp)).toEqual(['T01', 'T05', 'T09']);
  expect(overSimilar(p, null)).toBe(p);
});
