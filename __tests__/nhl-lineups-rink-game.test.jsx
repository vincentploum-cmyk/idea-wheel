import { describe, expect, test } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Rink, layoutSide } from '@/components/nhl/Rink';
import { buildGameRecord, shotMetrics } from '@/lib/nhl-data/game';
import { boxscore, playByPlay } from './fixtures/nhl';

describe('the rink layout on a lineup with a short line', () => {
  const sk = (name, pos, line) => ({ name, pos, line, inLineup: !!line });
  const lines = [1, 2, 3, 4].flatMap((n) => [sk(`LW ${n}`, 'LW', n), sk(`C ${n}`, 'C', n), sk(`RW ${n}`, 'RW', n)]);
  const at = (layout, name) => layout.placed.find((s) => s.p.name === name) || null;

  test('the slot an 11-forward lineup leaves empty is not filled with a skater who has no line', () => {
    const side = [...lines.filter((p) => p.name !== 'RW 1'), sk('Healthy Scratch', 'RW', null)];
    const layout = layoutSide(side);
    expect(at(layout, 'Healthy Scratch')).toBeNull();
    expect(layout.extras.map((p) => p.name)).toEqual(['Healthy Scratch']);
    expect(layout.placed.filter((s) => s.p.pos === 'RW')).toHaveLength(3);
  });

  test('a line the read does not hold at all, and a roster-only side, still fill by the skaters without a line', () => {
    const three = [...lines.filter((p) => p.line !== 4), sk('Spare Wing', 'RW', null), sk('Spare Centre', 'C', null)];
    const layout = layoutSide(three);
    expect(at(layout, 'Spare Wing').y).toBe(at(layout, 'Spare Centre').y);
    expect(at(layout, 'Spare Wing').y).toBeGreaterThan(at(layout, 'RW 3').y);
    const roster = layoutSide(lines.map((p) => ({ ...p, line: null, inLineup: false })));
    expect(roster.placed).toHaveLength(12);
    expect(roster.extras).toEqual([]);
  });
});

describe('the rink band hover', () => {
  const d = { season: { gp: 10, sog: 7, g: 0.8, icf: 14, iff: 12, iscf: 7 }, rank: { sog: 20, icf: 3, iff: 1, iscf: 5, g: 17 }, source: 'games', teamCount: 32 };
  test("names the first goals the opponent gave up to the position, which sit beside the windows, not in them", () => {
    const firstGoal = { games: 12, allowed: 4, rank: 3, bySlot: { LW1: 3, LW2: 1 } };
    const defense = Object.fromEntries(['LW', 'C', 'RW', 'D'].map((z) => [z, { ...d, windows: { l10: d }, firstGoal: z === 'LW' ? firstGoal : null }]));
    const side = { team: 'MTL', opp: 'STL', venue: 'H', source: 'preview', skaters: [], defense, propfinder: null, lines: null };
    const html = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="sog" />);
    const title = (z) => html.match(new RegExp(`<div class="nhlx-rk-zone is-\\w+[^"]*"[^>]*title="([^"]*)"[^>]*><b>${z}</b>`))[1];
    expect(title('LW')).toMatch(/first goal given up to LW in 4 of 12 games this season at this venue \(#3\): LW1 ×3, LW2 ×1/);
    expect(title('C')).not.toMatch(/first goal/);
  });
});

describe('shot attempts and the shootout', () => {
  const so = (eventId, typeDescKey, who) => ({ eventId, sortOrder: eventId, typeDescKey, periodDescriptor: { number: 5, periodType: 'SO' }, timeInPeriod: '00:00', details: { ...who, xCoord: 80, yCoord: 0 } });
  test('a shootout attempt is no shot attempt: nothing counted into iCF / iFF / iSF / iSCF / iHDCF', () => {
    expect(shotMetrics([so(1, 'shot-on-goal', { shootingPlayerId: 12 }), so(2, 'goal', { scoringPlayerId: 13 }), so(3, 'missed-shot', { shootingPlayerId: 14 })])).toEqual({});
    // The same attempt in overtime counts.
    expect(shotMetrics([{ ...so(1, 'shot-on-goal', { shootingPlayerId: 12 }), periodDescriptor: { number: 4, periodType: 'OT' } }])[12]).toMatchObject({ icf: 1, iff: 1, isf: 1 });
  });
  test('a game record with shootout plays after it keeps each skater\'s attempts', () => {
    const base = buildGameRecord(boxscore(), playByPlay());
    const pbp = playByPlay();
    const withSo = buildGameRecord(boxscore(), { ...pbp, plays: [...pbp.plays, so(99990, 'shot-on-goal', { shootingPlayerId: 1 }), so(99991, 'goal', { scoringPlayerId: 1 })] });
    const pick = (g) => g.skaters.map((s) => [s.name, s.icf, s.iff, s.iscf, s.ihdcf]);
    expect(pick(withSo)).toEqual(pick(base));
  });
});
