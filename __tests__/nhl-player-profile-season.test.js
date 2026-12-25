import { describe, expect, test } from '@jest/globals';
import { playerProfile, propfinderBehind } from '../lib/nhl-data/profile';
import { rowObj } from '../lib/nhl-data/ingest';

const row = (date, gameId, pid, team, opp, venue, pos, g, sog) => rowObj([date, gameId, pid, `P${pid}`, team, opp, venue, pos, 15, g, 0, sog, 0, 0, sog + 2, sog + 1, sog, 1, 0, 'W']);

describe('player profile: the season split', () => {
  test('the season split is the season of his last game, never last season’s games under this season’s label', () => {
    // 82 games in 2025-26 at 2 shots, 20 in 2026-27 at 5 shots and a goal: the rows the player route loads.
    const day = (start, i) => new Date(Date.UTC(start, 9, 1 + i * 2)).toISOString().slice(0, 10);
    const rows = [...Array.from({ length: 82 }, (_, i) => row(day(2025, i), 1000 + i, 1, 'ANA', 'OTT', i % 2 ? 'H' : 'A', 'LW', 0, 2)), ...Array.from({ length: 20 }, (_, i) => row(day(2026, i), 2000 + i, 1, 'ANA', 'OTT', i % 2 ? 'H' : 'A', 'LW', 1, 5))];
    const p = playerProfile(rows, { opp: 'OTT', venue: 'H' });
    expect(p.last.date.slice(0, 4)).toBe('2026');
    expect(p.stats.season).toMatchObject({ gp: 20, sog: 5, g: 1 });
    expect(p.hits.shots[2.5].season).toEqual({ hits: 20, gp: 20, rate: 1 });
    // Home and away are this season's too (2026-12-25); the windows and the opponent split still cross the seasons; `gp` is every stored game.
    expect(p.stats.l20.gp).toBe(20); expect(p.stats.h2h.gp).toBe(102); expect(p.stats.tonight.gp).toBe(10); expect([p.stats.home, p.stats.away]).toMatchObject([{ gp: 10, sog: 5 }, { gp: 10, sog: 5 }]); expect(p.hits.shots[2.5].tonight).toEqual({ hits: 10, gp: 10, rate: 1 }); expect(p.gp).toBe(102);
    // No game yet this season: last season's stands in under its own label (the card reads `last.date`).
    const before = playerProfile(rows.slice(0, 82), {});
    expect(before.stats.season.gp).toBe(82); expect(before.last.date < '2026-07-01').toBe(true);
  });
  test('PropFinder’s rows say which game they stop before, and nothing when they are level', () => {
    const rows = [row('2026-12-18', 1, 1, 'NYI', 'VGK', 'A', 'RW', 0, 2), row('2026-12-20', 2, 1, 'NYI', 'NYR', 'H', 'RW', 0, 2), row('2026-12-22', 3, 1, 'NYI', 'BOS', 'H', 'RW', 1, 4)];
    const pf = { season: 2026, gp: 2, asOf: '2026-12-22' };
    expect(propfinderBehind(rows, pf)).toEqual({ date: '2026-12-22', opp: 'BOS', venue: 'H' });
    expect(propfinderBehind(rows, { ...pf, gp: 3 })).toBeNull();
    expect(propfinderBehind(rows, { ...pf, gp: 1 })).toBeNull();   // a count off for another reason: the 12-20 game is before the pull
    expect(propfinderBehind(rows, null)).toBeNull();
  });
});
