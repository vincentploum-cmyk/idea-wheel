import { describe, expect, test } from '@jest/globals';
import { parseMatchup, teamAbbrFromText } from '../lib/nba/teams';

// A cheat sheet's matchup column may spell the teams by name: the separator is "@" or a word standing alone, never the
// "v" of Cavaliers or the "at" of Heat.
describe('parseMatchup on team names', () => {
  test('the separator is not read inside a name', () => {
    expect(parseMatchup('Cleveland Cavaliers @ Boston Celtics')).toEqual({ away: 'CLE', home: 'BOS' });
    expect(parseMatchup('Denver Nuggets @ Los Angeles Lakers')).toEqual({ away: 'DEN', home: 'LAL' });
    expect(parseMatchup('Heat @ Celtics')).toEqual({ away: 'MIA', home: 'BOS' });
    expect(parseMatchup('Cavs @ Mavs')).toEqual({ away: 'CLE', home: 'DAL' });
    expect(parseMatchup('Timberwolves vs Nuggets')).toEqual({ away: 'DEN', home: 'MIN' });
    expect(parseMatchup('Miami Heat at Boston Celtics')).toEqual({ away: 'MIA', home: 'BOS' });
    expect(parseMatchup('Golden State Warriors @ Lakers')).toEqual({ away: 'GS', home: 'LAL' });
  });
  test('the spellings that read before still do', () => {
    expect(parseMatchup('BOS @ NYK')).toEqual({ away: 'BOS', home: 'NY' });
    expect(parseMatchup('CLE@BOS')).toEqual({ away: 'CLE', home: 'BOS' });
    expect(parseMatchup('NY vs. BOS')).toEqual({ away: 'BOS', home: 'NY' });
    expect(parseMatchup('NY v BOS')).toEqual({ away: 'BOS', home: 'NY' });
    expect(parseMatchup('vs GSW', 'LAL')).toEqual({ away: 'GS', home: 'LAL' });
    expect(parseMatchup('@ Celtics', 'NY')).toEqual({ away: 'NY', home: 'BOS' });
    expect(parseMatchup('@Celtics', 'NY')).toEqual({ away: 'NY', home: 'BOS' });
    expect(parseMatchup('vs Cavaliers', 'NY')).toEqual({ away: 'CLE', home: 'NY' });
  });
  test('a lone team name is no matchup', () => {
    expect(parseMatchup('Atlanta Hawks', 'BOS')).toBeNull();
  });
  test('free text reads its longest name: the Hornets are not the Nets', () => {
    expect(teamAbbrFromText('Charlotte Hornets (3-2)')).toBe('CHA');
    expect(teamAbbrFromText('Brooklyn Nets (3-2)')).toBe('BKN');
  });
});
