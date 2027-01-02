/** The player card's "Back-to-back" box (Vincent, 2027-01-01): his games on the second night of his team's back-to-backs. */
import { backToBack, backToBackGames, playedNightBefore } from '@/lib/nhl-data/back-to-back';
import { similarDefense } from '@/lib/nhl-data/similar-defense';
import { b2bNote, graphGames, overSimilar } from '@/components/nhl/PlayerCard';

const row = (playerId, team, opp, date, sog, g = 0) => ({ playerId, team, opp, venue: 'H', pos: 'C', line: 1, date, gameId: Number(date.replaceAll('-', '')) * 10 + (team === 'AAA' ? 1 : 2), sog, iscf: 1, g, a: 0, toi: 18 });
const his = [
  row(1, 'AAA', 'BBB', '2026-11-01', 4), row(1, 'AAA', 'CCC', '2026-11-02', 1),          // second night
  row(1, 'AAA', 'BBB', '2026-11-05', 3), row(1, 'AAA', 'DDD', '2026-11-11', 3, 1),        // he sat out the 10th, his team played
  row(1, 'AAA', 'EEE', '2026-11-20', 5),                                                  // another team played the 19th
  row(1, 'AAA', 'EEE', '2026-12-01', 9),                                                  // the card's own date
  row(1, 'AAA', 'EEE', '2026-03-01', 2), row(1, 'AAA', 'EEE', '2026-03-02', 2),           // last season
];
const rows = [...his, row(2, 'AAA', 'CCC', '2026-11-10', 2), row(3, 'ZZZ', 'CCC', '2026-11-19', 2), row(2, 'AAA', 'CCC', '2026-11-30', 2)];
const read = () => backToBack(rows, his, { opp: 'DDD', venue: 'H', date: '2026-12-01' });

test('the night after his team played, whether he did or not; this season, before the date', () => {
  expect(backToBackGames(rows, his, '2026-12-01').map((g) => g.date)).toEqual(['2026-11-02', '2026-11-11']);
  const b = read();
  expect(b.hits.shots[2.5].season).toMatchObject({ hits: 1, gp: 2 });
  expect(b.stats.season).toMatchObject({ gp: 2, sog: 2 });
  expect(b.rest).toMatchObject({ gp: 3, sog: 4 });
  expect(b.h2hGames.map((g) => g.opp)).toEqual(['DDD']);
});

test('the card draws those games alone and reads his average beside the others', () => {
  const p = { games: his, last: his[5], stats: {}, hits: {} };
  const b = read();
  expect(graphGames(overSimilar(p, b), 'season', 'H').map((g) => g.date)).toEqual(['2026-11-02', '2026-11-11']);
  expect(b2bNote(b, b, 'shots')).toBe('2 games on the second night of a B2B this season: 2.0 shots a game, 4.0 in his other 3.');
  expect(b2bNote(b, { games: [1] }, 'shots', true)).toBe('Both boxes: 1 of those games was also the second night of a B2B.');
});

// Vincent, 2027-01-02: "B2b boxes should only be visible on the player's card if they are indeed on a b2b"
test('on a back-to-back tonight: his team played the night before, whether he did or not', () => {
  expect(playedNightBefore(rows, 'AAA', '2026-12-01')).toBe(true);    // the 30th, without him
  expect(playedNightBefore(rows, 'AAA', '2026-11-20')).toBe(false);   // another team played the 19th
  expect(playedNightBefore(rows, 'AAA', '2026-11-04')).toBe(false);
  expect(playedNightBefore(rows, null, '2026-12-01')).toBe(false);
});

test('none yet: an empty set, not an error', () => {
  const b = backToBack(rows, his.slice(0, 1), { date: '2026-12-01' });
  expect(b.games).toEqual([]);
  expect(b.rest.gp).toBe(1);
});

test('similar defenses carry their own back-to-backs', () => {
  const league = [];
  for (let n = 1; n <= 9; n += 1) ['BBB', 'CCC', 'DDD', 'EEE'].forEach((opp, i) => league.push({ ...row(50 + i, 'QQQ', opp, `2026-10-${String(n + 10)}`, 9 - i), gameId: n * 10 + i }));
  const all = [...rows, ...league];
  const s = similarDefense(all, his, { opp: 'DDD', pos: 'C', venue: 'H', date: '2026-12-01' }).shots;
  expect(s.games.length).toBeGreaterThan(s.b2b.games.length);
  expect(s.b2b.games.map((g) => g.date)).toEqual(['2026-11-02', '2026-11-11']);
});
