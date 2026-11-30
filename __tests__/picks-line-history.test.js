// The lines across a night's pulls (2026-11-24): where each line opened, and a started game's lines kept from before tip.
import { describe, expect, test } from '@jest/globals';
import { carryForward, moveOf } from '../lib/picks/line-history';
import { impliedProb } from '../lib/nfl/odds';

const pull = (at, players) => ({ at, data: { players } });
const games = [{ away: 'IND', home: 'DET', date: '2026-11-24T00:00:00Z' }, { away: 'LAL', home: 'PHX', date: '2026-11-24T03:00:00Z' }];

describe('carryForward', () => {
  test('the first pull opens every line at its own price; a later pull keeps the open and moves the price', () => {
    const first = carryForward(null, pull('2026-11-23T14:47:00Z', [{ key: 'a', team: 'LAL', props: [{ market: 'pts', line: 24.5, odds: -110, underOdds: -110, fair: 0.5 }] }]), { games, now: '2026-11-23T14:47:00Z' }).pull;
    expect(first.data.players[0].props[0].open).toEqual({ line: 24.5, odds: -110, underOdds: -110, fair: 0.5, at: '2026-11-23T14:47:00Z' });
    const second = carryForward(first, pull('2026-11-23T22:23:00Z', [{ key: 'a', team: 'LAL', props: [{ market: 'pts', line: 25.5, odds: -105, underOdds: -115 }] }]), { games, now: '2026-11-23T22:23:00Z' });
    expect(second.pull.data.players[0].props[0]).toMatchObject({ line: 25.5, open: { line: 24.5, odds: -110, at: '2026-11-23T14:47:00Z' } });
    expect(second.carried.opened).toBe(1);
  });

  test('a started game keeps its lines when the pull near the late tips no longer lists them', () => {
    const prev = pull('2026-11-23T22:23:00Z', [
      { key: 'early', team: 'IND', props: [{ market: 'pts', line: 18.5, odds: -110, underOdds: -110 }] },
      { key: 'late', team: 'LAL', props: [{ market: 'reb', line: 7.5, odds: -120, underOdds: 100 }] },
    ]);
    const next = pull('2026-11-24T01:00:00Z', [{ key: 'late', team: 'LAL', props: [{ market: 'reb', line: 8.5, odds: -110, underOdds: -110 }] }]);
    const { pull: out, carried } = carryForward(prev, next, { games, now: '2026-11-24T01:00:00Z' });
    expect(out.data.players.map((p) => p.key)).toEqual(['late', 'early']);
    expect(out.data.players[1].props[0]).toMatchObject({ line: 18.5, open: { line: 18.5 } });
    expect(carried.keptPlayers).toBe(1);
    // A game still to start is never kept from the old pull: its lines are the books' now.
    const notYet = carryForward(prev, pull('2026-11-23T23:00:00Z', []), { games, now: '2026-11-23T23:00:00Z' });
    expect(notYet.pull.data.players).toEqual([]);
  });

  test('a line taken down for a pull keeps where it opened', () => {
    const now1 = '2026-11-23T14:47:00Z'; const now2 = '2026-11-23T22:23:00Z'; const now3 = '2026-11-23T23:40:00Z';
    const pts = { market: 'pts', line: 24.5, odds: -110, underOdds: -110 };
    const reb = { market: 'reb', line: 7.5, odds: -110, underOdds: -110 };
    const last = [{ key: 'a', team: 'LAL', props: [{ market: 'pts', line: 21.5, odds: -115, underOdds: -105 }, { ...reb, line: 6.5 }] }];
    const first = carryForward(null, pull(now1, [{ key: 'a', team: 'LAL', props: [pts, reb] }]), { games, now: now1 }).pull;
    // The market alone is missing from the middle pull, then the player with it.
    for (const middle of [[{ key: 'a', team: 'LAL', props: [reb] }], []]) {
      const second = carryForward(first, pull(now2, middle), { games, now: now2 }).pull;
      const third = carryForward(second, pull(now3, last), { games, now: now3 });
      const by = Object.fromEntries(third.pull.data.players[0].props.map((r) => [r.market, r]));
      expect(by.pts.open).toEqual({ line: 24.5, odds: -110, underOdds: -110, at: now1 });
      expect(by.reb.open).toMatchObject({ line: 7.5, at: now1 });
      expect(third.carried.opened).toBe(2);
    }
  });

  test('moveOf: the side’s implied chance now less at the open, or the line’s move', () => {
    const row = { line: 24.5, odds: -130, underOdds: 105, open: { line: 24.5, odds: -110, underOdds: -110 } };
    expect(moveOf(row, 'over', impliedProb).price).toBeCloseTo(0.565 - 0.524, 2);
    expect(moveOf(row, 'under', impliedProb).price).toBeLessThan(0);
    expect(moveOf({ ...row, line: 25.5 }, 'over', impliedProb)).toEqual({ line: 1, price: null });
  });
});

describe('two players of one name on the slate', () => {
  test('each keeps his own open line (the key is the name alone, so the team is part of it)', () => {
    const pull = { at: '2026-11-28T14:00:00Z', data: { players: [
      { key: 'jalen williams', team: 'OKC', props: [{ market: 'pts', line: 20.5, odds: -110, underOdds: -110 }] },
      { key: 'jalen williams', team: 'DEN', props: [{ market: 'pts', line: 6.5, odds: -115, underOdds: -105 }] },
    ] } };
    const { pull: out, carried } = carryForward(null, pull, { games: [] });
    expect(out.data.players.map((p) => p.props[0].open.line)).toEqual([20.5, 6.5]);
    expect(carried.opened).toBe(0);
    // The next pull: each keeps his own open, not the other's.
    const next = { at: '2026-11-28T18:00:00Z', data: { players: [
      { key: 'jalen williams', team: 'DEN', props: [{ market: 'pts', line: 7.5, odds: -110, underOdds: -110 }] },
      { key: 'jalen williams', team: 'OKC', props: [{ market: 'pts', line: 21.5, odds: -110, underOdds: -110 }] },
    ] } };
    const again = carryForward(out, next, { games: [] }).pull;
    expect(again.data.players.map((p) => [p.team, p.props[0].open.line])).toEqual([['DEN', 6.5], ['OKC', 20.5]]);
  });
});

