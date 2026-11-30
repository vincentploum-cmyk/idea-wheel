import { describe, expect, test } from '@jest/globals';
import { parseCheatSheet as parseNfl, parseSide, classifyHeader as nflHeader } from '../lib/nfl/cheatsheet';
import { parseCheatSheet as parseNba, classifyHeader as nbaHeader } from '../lib/nba/cheatsheet';

const brief = (rows) => rows.map((r) => ({ p: r.player, m: r.market, line: r.line, side: r.side }));

describe('the side of a play', () => {
  test('the whole word leads a longer cell', () => {
    expect(parseSide('Under 245.5')).toBe('under');
    expect(parseSide('Over 245.5')).toBe('over');
    expect(parseSide('under (-115)')).toBe('under');
    expect(parseSide('U 245.5')).toBe('under');
    expect(parseSide('Overtime')).toBeNull();
    expect(parseSide('Underdog')).toBeNull();
    expect(parseSide('Unders')).toBeNull();
  });
  test('"Under 245.5" in a Pick column, or after the market’s name, is an under', () => {
    const pick = parseNfl({ text: 'Player,Team,Market,Line,Pick,Odds\nJosh Allen,BUF,Passing Yards,245.5,Under 245.5,-115\n', fileName: 'x.csv' });
    expect(pick.rows[0]).toMatchObject({ market: 'pass_yds', line: 245.5, side: 'under', odds: -115 });
    const prop = parseNfl({ text: 'Player,Team,Prop,Odds\nJosh Allen,BUF,Passing Yards Under 245.5,-115\nJosh Allen,BUF,Over 1.5 Passing TDs,-140\nJames Cook,BUF,Rushing Yards u74.5,-110\n', fileName: 'x.csv' });
    expect(brief(prop.rows)).toEqual([{ p: 'Josh Allen', m: 'pass_yds', line: 245.5, side: 'under' }, { p: 'Josh Allen', m: 'pass_td', line: 1.5, side: 'over' }, { p: 'James Cook', m: 'rush_yds', line: 74.5, side: 'under' }]);
  });
});

describe('the line of a play', () => {
  test('a digit in the market’s own name is not the line', () => {
    const { rows, warnings } = parseNfl({ text: 'Player,Team,Prop,Odds\nJames Cook,BUF,1st TD,+900\nJames Cook,BUF,2+ TDs,+450\nJosh Allen,BUF,1st Half Pass Yards Over 110.5,-115\nJosh Allen,BUF,Over 245.5 Passing Yards,-115\nJames Cook,BUF,Anytime TD,+120\n', fileName: 'x.csv' });
    expect(warnings).toEqual([]);
    expect(brief(rows)).toEqual([
      { p: 'James Cook', m: 'first_td', line: 0.5, side: 'yes' },
      { p: 'James Cook', m: 'two_td', line: 1.5, side: 'yes' },
      { p: 'Josh Allen', m: 'h1_pass_yds', line: 110.5, side: 'over' },
      { p: 'Josh Allen', m: 'pass_yds', line: 245.5, side: 'over' },
      { p: 'James Cook', m: 'anytime_td', line: 0.5, side: 'yes' },
    ]);
  });
  test('the NBA’s threes: "3PT Made Over 4.5" is 4.5, and no number is no line', () => {
    const { rows, warnings } = parseNba({ text: 'Player,Team,Opp,Market,Line,Odds\nStephen Curry,GS,vs LAL,3PT Made Over 4.5,,-110\nStephen Curry,GS,vs LAL,3-Pointers Made,,-110\nStephen Curry,GS,vs LAL,Points Over 26.5,,-110\nStephen Curry,GS,vs LAL,Assists 6.5,,-110\n', fileName: 'x.csv' });
    expect(brief(rows)).toEqual([{ p: 'Stephen Curry', m: 'tpm', line: 4.5, side: 'over' }, { p: 'Stephen Curry', m: 'pts', line: 26.5, side: 'over' }, { p: 'Stephen Curry', m: 'ast', line: 6.5, side: 'over' }]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/Stephen Curry .* has no line/);
  });
});

describe('a window header is a hit-rate column, not a market', () => {
  test('"Last 5" / "Last 10" on the NBA (the Assists alias sits inside "last")', () => {
    expect(nbaHeader('Last 5')).toEqual({ role: 'hit', window: 'l5' });
    expect(nbaHeader('Last 10')).toEqual({ role: 'hit', window: 'l10' });
    expect(nbaHeader('Last 10 Hit %')).toEqual({ role: 'hit', window: 'l10' });
    expect(nbaHeader('L10 %')).toEqual({ role: 'hit', window: 'l10' });
    expect(nbaHeader('L5')).toEqual({ role: 'hit', window: 'l5' });
    // A market beside the window is still that market's column.
    expect(nbaHeader('REB L10 %')).toEqual({ role: 'wide', market: 'reb', part: 'hit', window: 'l10' });
    expect(nbaHeader('AST L5 Avg')).toMatchObject({ role: 'wide', market: 'ast', part: 'avg', window: 'l5' });
    expect(nflHeader('Last 5')).toEqual({ role: 'hit', window: 'l5' });
  });
  test('the long and the wide sheet keep their hit rates and store no assists average', () => {
    const long = parseNba({ text: 'Player,Team,Opp,Market,Line,Odds,Last 5,Last 10,Season\nStephen Curry,GS,vs LAL,Points,26.5,-110,80%,70%,60%\n', fileName: 'x.csv' });
    expect(long.warnings).toEqual([]);
    expect(long.rows).toHaveLength(1);
    expect(long.rows[0]).toMatchObject({ market: 'pts', line: 26.5, hit: { l5: 0.8, l10: 0.7, season: 0.6 } });
    const wide = parseNba({ text: 'Player,Team,Opp,PTS,PTS Odds,Last 5,Last 10\nStephen Curry,GS,vs LAL,26.5,-110,80%,70%\nLeBron James,LAL,@ GS,24.5,-115,60%,50%\n', fileName: 'x.csv' });
    expect(wide.warnings).toEqual([]);
    expect(wide.rows.map((r) => [r.player, r.market, r.hit])).toEqual([['Stephen Curry', 'pts', { l5: 0.8, l10: 0.7 }], ['LeBron James', 'pts', { l5: 0.6, l10: 0.5 }]]);
  });
});

describe('a PDF page with its own header under a title line', () => {
  const page1 = { sheet: 'Page 1', rows: [['Quarterbacks'], ['Player', 'Team', 'Pass Yds', 'Pass Yds Odds'], ['Josh Allen', 'BUF', '245.5', '-115']] };
  test('reads under its own header, which the next pages then run on from', () => {
    const tables = [
      page1,
      { sheet: 'Page 2', rows: [['Receivers'], ['Player', 'Team', 'Rec Yds', 'Rec Yds Odds'], ['Khalil Shakir', 'BUF', '48.5', '-110']] },
      { sheet: 'Page 3', rows: [['Keon Coleman', 'BUF', '39.5', '-105']] },
    ];
    const { rows, warnings, sheets } = parseNfl({ fileName: 'wk7.pdf', tables });
    expect(warnings).toEqual([]);
    expect(brief(rows)).toEqual([{ p: 'Josh Allen', m: 'pass_yds', line: 245.5, side: 'over' }, { p: 'Khalil Shakir', m: 'rec_yds', line: 48.5, side: 'over' }, { p: 'Keon Coleman', m: 'rec_yds', line: 39.5, side: 'over' }]);
    expect(sheets.map((s) => s.rows)).toEqual([1, 1, 1]);
  });
  test('the rows above a page’s header still run on from the page before', () => {
    const tables = [
      page1,
      { sheet: 'Page 2', rows: [['Patrick Mahomes', 'KC', '270.5', '+100'], ['Player', 'Team', 'Rec Yds', 'Rec Yds Odds'], ['Khalil Shakir', 'BUF', '48.5', '-110']] },
    ];
    const { rows, sheets } = parseNfl({ fileName: 'wk7.pdf', tables });
    expect(brief(rows).map((r) => [r.p, r.m])).toEqual([['Josh Allen', 'pass_yds'], ['Patrick Mahomes', 'pass_yds'], ['Khalil Shakir', 'rec_yds']]);
    expect(sheets.map((s) => [s.name, s.rows])).toEqual([['Page 1', 1], ['Page 2', 2]]);
  });
});

describe('an alternate line written "N+" in the market cell', () => {
  test('"25+ Points" is over 24.5, as the site writes o24.5 (markOf); a counting market only', () => {
    const csv = (rows) => ['Player,Team,Prop', ...rows].join('\n');
    const nba = require('../lib/nba/cheatsheet');
    const nfl = require('../lib/nfl/cheatsheet');
    const a = nba.parseCheatSheet({ text: csv(['LeBron James,LAL,25+ Points', 'Steph Curry,GSW,2+ Threes']), fileName: 'sheet.csv' });
    expect(a.rows.map((r) => [r.market, r.line, r.side])).toEqual([['pts', 24.5, 'over'], ['tpm', 1.5, 'over']]);
    const b = nfl.parseCheatSheet({ text: csv(['Derrick Henry,BAL,60+ Rushing Yards']), fileName: 'sheet.csv' });
    expect(b.rows.map((r) => [r.market, r.line, r.side])).toEqual([['rush_yds', 59.5, 'over']]);
  });
});

