/**
 * @jest-environment node
 */
// Team Tendencies' lean on the NFL's yards / volume lines (Vincent, 2026-12-13; docs/audits/2026-12-13-nfl-propfinder-pages.md).
import { describe, expect, test } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import NflLeans from '../components/nfl/NflLeans';
import { tendTeams, leanOf, leanRead, leanRows, leanHit, leanSummary, mergeLeanLog, LEAN } from '../lib/nfl/tendencies';
import { digestPages, DIGEST_V } from '../lib/nfl/matchups';

const PAGE = { season: 2026, teams: [
  { teamCode: 'MIA', proeRank: 32, neutralPaceRank: 10, defEpaPassRank: 20, defEpaRushRank: 10 },
  { teamCode: 'CHI', proeRank: 4, neutralPaceRank: 5, defEpaPassRank: 2, defEpaRushRank: 30 },
] };
const teams = tendTeams(PAGE);

describe('the Tendencies lean', () => {
  test('the page reads into ranks, and the digest carries them', () => {
    expect(teams.MIA).toEqual({ proeRank: 32, paceRank: 10, defPassRank: 20, defRushRank: 10 });
    const d = digestPages({ tendencies: PAGE });
    expect(d.v).toBe(DIGEST_V);
    expect(d.tend.CHI.defRushRank).toBe(30);
    expect(tendTeams(null)).toBeNull();
  });
  test('passing reads his offense’s pass rate and the defense against the pass; rushing the mirror', () => {
    // MIA run-first (PROE 32nd) against CHI's 2nd-best pass defense: the passing game leans under, hard.
    expect(leanOf(teams, { market: 'rec_yds', team: 'MIA', opp: 'CHI' })).toBeCloseTo((16.5 - 32) / 16 + (2 - 16.5) / 16, 3);
    // MIA's run game against CHI's 30th run defense: over.
    expect(leanOf(teams, { market: 'rush_att', team: 'MIA', opp: 'CHI' })).toBeCloseTo((32 - 16.5) / 16 + (30 - 16.5) / 16, 3);
    expect(leanOf(teams, { market: 'anytime_td', team: 'MIA', opp: 'CHI' })).toBeNull();
    expect(leanOf(teams, { market: 'rec_yds', team: 'MIA', opp: 'NYJ' })).toBeNull();
  });
  test('the read moves the no-vig chance by the lean on its log-odds', () => {
    expect(leanRead(0.5, 1)).toBeCloseTo(1 / (1 + Math.exp(-LEAN.c)), 3);
    expect(leanRead(0.5, 0)).toBe(0.5);
    expect(leanRead(null, 1)).toBeNull();
  });
  test('the rows: strong leans toward the over only, at the best price; out players and started games left out', () => {
    const games = [{ id: 1, date: '2099-01-01T18:00Z', home: 'CHI', away: 'MIA', sides: { MIA: { opp: 'CHI', players: [{ key: 'gone', out: true }] }, CHI: { opp: 'MIA', players: [] } } },
      { id: 2, final: true, sides: { NYJ: { opp: 'DEN', players: [] } } }];
    const players = [
      { key: 'wr', name: 'A Receiver', team: 'MIA', pos: 'WR', props: [
        { market: 'rec_yds', line: 40.5, odds: -110, underOdds: -105, book: 'X', underBook: 'Y', books: 12, fair: 0.5, isMain: true },
        { market: 'rec_yds', line: 60.5, odds: 150, underOdds: -190, books: 12, fair: 0.38, isMain: false },
        { market: 'anytime_td', line: 0.5, odds: 200, books: 12, fair: 0.3, isMain: true }] },
      { key: 'gone', name: 'Out Man', team: 'MIA', props: [{ market: 'rec_yds', line: 30.5, odds: -110, underOdds: -110, books: 9, fair: 0.5, isMain: true }] },
      { key: 'one', name: 'One Book', team: 'MIA', props: [{ market: 'rec_yds', line: 20.5, odds: -110, underOdds: -110, books: 1, fair: 0.5, isMain: true }] },
      { key: 'rb', name: 'A Back', team: 'MIA', props: [{ market: 'rush_att', line: 12.5, odds: 105, underOdds: -125, book: 'Z', books: 10, fair: 0.47, isMain: true }] },
      { key: 'jet', name: 'Jet', team: 'NYJ', props: [{ market: 'rec_yds', line: 30.5, odds: -110, underOdds: -110, books: 9, fair: 0.5, isMain: true }] },
    ];
    const rows = leanRows({ players, games, teams });
    // The receiver's strong under lean is not listed: Vincent never bets an under (2026-12-14).
    expect(rows.map((r) => r.id)).toEqual(['rb|rush_att|12.5|over']);
    const rb = rows[0];
    expect(rb).toMatchObject({ side: 'over', odds: 105, book: 'Z', fair: 0.47, game: '1', opp: 'CHI', home: false });
    expect(rb.read).toBeGreaterThan(0.47);
    expect(rb.edge).toBeCloseTo(rb.read - 100 / 205, 2);
    expect(leanRows({ players, games, teams: null })).toEqual([]);
  });
  test('graded at its line: a push or no figure is no grade; the summary pays each line at its price', () => {
    expect(leanHit({ side: 'under', line: 40.5 }, 22)).toBe(1);
    expect(leanHit({ side: 'over', line: 12.5 }, 12)).toBe(0);
    expect(leanHit({ side: 'over', line: 3 }, 3)).toBeNull();
    expect(leanHit({ side: 'over', line: 3 }, null)).toBeNull();
    const s = leanSummary([{ side: 'under', market: 'rec_yds', odds: 100, implied: 0.5, read: 0.6, fair: 0.5, hit: 1 }, { side: 'over', market: 'rush_att', odds: -200, implied: 0.667, read: 0.7, fair: 0.65, hit: 0 }, { side: 'over', market: 'rush_att', hit: null }]);
    expect(s).toMatchObject({ n: 2, hits: 1, landed: 0.5, ret: 0 });
    expect(s.unders.n).toBe(1); expect(s.byKind.rush.n).toBe(1);
  });
  test('the log keeps each game’s newest rows until kickoff and never writes it after', () => {
    const now = Date.parse('2026-12-13T17:00:00Z');
    const games = [{ id: 1, date: '2026-12-13T18:00:00Z', away: 'MIA', home: 'CHI' }, { id: 2, date: '2026-12-13T16:00:00Z', away: 'A', home: 'B' }];
    const rows = [{ game: '1', id: 'a' }, { game: '2', id: 'b' }];
    const first = mergeLeanLog(null, { rows, games, now });
    expect(first).toMatchObject({ logged: 1, late: 1, frozen: 0 });
    expect(Object.keys(first.log.games)).toEqual(['1']);
    const after = mergeLeanLog(first.log, { rows: [{ game: '1', id: 'changed' }], games, now: Date.parse('2026-12-13T19:00:00Z') });
    expect(after).toMatchObject({ logged: 0, frozen: 1 });
    expect(after.log.games['1'].rows).toEqual([{ game: '1', id: 'a' }]);
  });
  test('the Lean tab lists the overs of the games still to start, price first; an under logged before is not shown', () => {
    const leans = [
      { id: 'a', game: '1', start: '2099-01-01T18:00:00Z', team: 'MIA', opp: 'CHI', home: true, key: 'a', player: 'A Receiver', pos: 'WR', market: 'receptions', side: 'over', line: 2.5, odds: -143, book: 'Betano', books: 20, fair: 0.596, read: 0.708, implied: 0.588, edge: 0.12, lean: 1.75 },
      { id: 'c', game: '1', start: '2099-01-01T18:00:00Z', team: 'MIA', opp: 'CHI', home: true, key: 'c', player: 'Old Under', market: 'rec_yds', side: 'under', line: 30.5, odds: -110, fair: 0.5, read: 0.6, implied: 0.524, edge: 0.076, lean: 1 },
      { id: 'b', game: '2', start: '2000-01-01T18:00:00Z', team: 'NYJ', opp: 'DEN', home: false, key: 'b', player: 'Started Man', market: 'rec_yds', side: 'over', line: 30.5, odds: -110, fair: 0.5, read: 0.6, implied: 0.524, edge: 0.076, lean: 1 },
    ];
    const html = renderToStaticMarkup(React.createElement(NflLeans, { board: { leans }, now: Date.parse('2026-12-13T12:00:00Z') }));
    expect(html).toContain('A Receiver');
    expect(html).toContain('o2.5');
    expect(html).not.toContain('Old Under');
    expect(html).toContain('-143');
    expect(html).toContain('+12');
    expect(html).not.toContain('Started Man');
    expect(renderToStaticMarkup(React.createElement(NflLeans, { board: { leans: [] } }))).toContain('No line leans that far');
  });
});
