import { describe, expect, test } from '@jest/globals';
import { parseLineTweet, parseLineChanges, applyLineChanges, latestTeamLines, linesToPlayers } from '../lib/nhl-data/gamedaytweets';

const D = (id, name, pos) => ({ id, name, pos, team: 'NJD' });
const NJD = [
  D(1, 'Timo Meier', 'LW'), D(2, 'Nico Hischier', 'C'), D(3, 'Stefan Noesen', 'RW'),
  D(4, 'Jesper Bratt', 'LW'), D(5, 'Jack Hughes', 'C'), D(6, 'Anthony Mantha', 'RW'),
  D(7, 'Arseny Gritsyuk', 'LW'), D(8, 'Evgenii Rodrigues', 'C'), D(9, 'Dawson Mercer', 'RW'),
  D(10, 'Nolan Lombardi', 'LW'), D(11, 'Cody Glass', 'C'), D(12, 'Jesper Boqvist', 'RW'),
  D(13, 'Luke Hughes', 'D'), D(14, 'Dougie Hamilton', 'D'), D(15, 'Jonas Siegenthaler', 'D'),
  D(16, 'Brett Pesce', 'D'), D(17, 'Brenden Dillon', 'D'), D(18, 'Simon Nemec', 'D'), D(19, 'Jacob Markstrom', 'G'),
  D(20, 'Paul Cotter', 'LW'), D(21, 'Dennis Cholowski', 'D'),
];
const full = 'Devils lines at morning skate:\nMeier-Hischier-Noesen\nBratt-Hughes-Mantha\nGritsyuk-Rodrigues-Mercer\nLombardi-Glass-Boqvist\nL. Hughes-Hamilton\nSiegenthaler-Pesce\nDillon-Nemec';
const names = (rows) => rows.map((row) => row.map((p) => p.name));
const apply = (tweet) => applyLineChanges(parseLineTweet(full, NJD), parseLineChanges(tweet, NJD));
const MORNING = [
  ['Timo Meier', 'Nico Hischier', 'Stefan Noesen'],
  ['Jesper Bratt', 'Jack Hughes', 'Anthony Mantha'],
  ['Arseny Gritsyuk', 'Evgenii Rodrigues', 'Dawson Mercer'],
  ['Nolan Lombardi', 'Cody Glass', 'Jesper Boqvist'],
];

describe('a change tweet that names a replacement or a swap', () => {
  test('"X in for Y": X takes Y\'s slot, Y leaves, the linemates stay', () => {
    for (const tweet of [
      'Lineup change for the #NJDevils tonight. Cotter in for Mercer.',
      'Cotter draws in for Mercer tonight.',
      'Cotter replaces Mercer on the third line.',
      'Mercer is replaced by Cotter on the third line.',
    ]) {
      const lines = apply(tweet);
      expect(names(lines.forwards)).toEqual([MORNING[0], MORNING[1], ['Arseny Gritsyuk', 'Evgenii Rodrigues', 'Paul Cotter'], MORNING[3]]);
      expect(lines.defense).toHaveLength(3);
    }
    // A pair: the partner stays.
    expect(names(apply('Cholowski draws in for Dillon tonight.').defense)[2]).toEqual(['Dennis Cholowski', 'Simon Nemec']);
  });

  test('a replacement between two dressed players exchanges their slots', () => {
    expect(names(apply('Line change: Mercer in for Mantha on the second line.').forwards)).toEqual([
      MORNING[0], ['Jesper Bratt', 'Jack Hughes', 'Dawson Mercer'], ['Arseny Gritsyuk', 'Evgenii Rodrigues', 'Anthony Mantha'], MORNING[3],
    ]);
  });

  test('"X and Y swap / flip": the two exchange slots', () => {
    expect(names(apply('Line change: Mercer and Bratt swap spots.').forwards)).toEqual([
      MORNING[0], ['Dawson Mercer', 'Jack Hughes', 'Anthony Mantha'], ['Arseny Gritsyuk', 'Evgenii Rodrigues', 'Jesper Bratt'], MORNING[3],
    ]);
    const flipped = apply('Siegenthaler and Dillon flip on the back end.');
    expect(names(flipped.defense)).toEqual([['Luke Hughes', 'Dougie Hamilton'], ['Brenden Dillon', 'Brett Pesce'], ['Jonas Siegenthaler', 'Simon Nemec']]);
    expect(names(flipped.forwards)).toEqual(MORNING);
  });

  test('a replacement that names three players, or a player the lines do not hold, changes nothing', () => {
    expect(parseLineChanges('Cotter in for Mercer beside Rodrigues.', NJD)).toBeNull();
    expect(names(apply('Mercer in for Cotter tonight.').forwards)).toEqual(MORNING);
  });

  test('through latestTeamLines the newcomer holds the slot and the player he replaced is in no line', () => {
    const snowflake = (iso) => String((BigInt(Date.parse(iso)) - 1288834974657n) << 22n);
    const block = (handle, id, dateText, text) => `<blockquote class="tweet full-sized-tweet"><div><a class="handle" href="https://x.com/${handle}">@${handle}</a></div><p><a class="handle" href="https://x.com/${handle}">@${handle}</a>${text.replace(/\n/g, '<br>')}</p><a href="https://x.com/${handle}/status/${id}">${dateText}</a></blockquote>`;
    const page = `<html><body>${block('amandacstein', snowflake('2026-10-13T22:35:00Z'), 'Oct 13, 2026', 'Cotter in for Mercer.')}${block('amandacstein', snowflake('2026-10-13T15:10:00Z'), 'Oct 13, 2026', full)}</body></html>`;
    const got = latestTeamLines(page, NJD, { since: '2026-10-13', until: '2026-10-14T03:00:00.000Z' });
    expect(got.players['paul cotter']).toMatchObject({ pos: 'RW', line: 3 });
    expect(got.players['dawson mercer']).toBeUndefined();
    expect(got.players['arseny gritsyuk']).toMatchObject({ pos: 'LW', line: 3 });
    expect(got.meta).toMatchObject({ at: '2026-10-13T22:35:00.000Z', changed: 1 });
  });
});

describe('a change tweet that also lists who sits', () => {
  test('a "Scratches:" / "Extras:" / "Injured:" sentence is never a group of linemates', () => {
    const want = [['Dawson Mercer', 'Timo Meier', 'Nico Hischier']];
    for (const tail of ['Scratches: Gritsyuk, Lombardi', 'Healthy scratches: Gritsyuk, Lombardi', 'Extras: Gritsyuk, Lombardi', 'Injured: Gritsyuk, Lombardi', 'Out: Gritsyuk, Lombardi', 'Gritsyuk and Lombardi are healthy scratches.']) {
      expect(names(parseLineChanges(`Line changes: Mercer up with Timo and Nico.\n${tail}`, NJD).map((g) => g.players))).toEqual(want);
    }
    const lines = apply('Line changes: Mercer up with Timo and Nico.\nScratches: Gritsyuk, Lombardi');
    expect(names(lines.forwards).slice(2)).toEqual([['Arseny Gritsyuk', 'Evgenii Rodrigues', 'Stefan Noesen'], MORNING[3]]);
    // The label of a change tweet is still only a label.
    expect(parseLineChanges('Lineup change: Mercer moves up with Hischier and Meier.', NJD)).toHaveLength(1);
  });
});

describe('two lone moves in one change tweet', () => {
  test('each displaced player takes the slot his own replacement left, whatever the order of the sentences', () => {
    for (const tweet of ['Lombardi up with Hischier and Noesen. Mercer up with Hughes and Mantha.', 'Mercer up with Hughes and Mantha. Lombardi up with Hischier and Noesen.']) {
      const lines = apply(tweet);
      expect(names(lines.forwards)).toEqual([
        ['Nolan Lombardi', 'Nico Hischier', 'Stefan Noesen'],
        ['Dawson Mercer', 'Jack Hughes', 'Anthony Mantha'],
        ['Arseny Gritsyuk', 'Evgenii Rodrigues', 'Jesper Bratt'],
        ['Timo Meier', 'Cody Glass', 'Jesper Boqvist'],
      ]);
    }
  });
});

describe('rows of a lines tweet that are not skaters', () => {
  const P = (id, name, pos) => ({ id, name, pos, team: 'TBL' });
  const TBL = [P(1, 'Gage Goncalves', 'C'), P(2, 'Brayden Point', 'C'), P(3, 'Nikita Kucherov', 'RW'), P(4, 'Brandon Hagel', 'LW'), P(5, 'Anthony Cirelli', 'C'),
    P(6, 'Jake Guentzel', 'LW'), P(7, 'Ilya Mikheyev', 'RW'), P(8, 'Zemgus Girgensons', 'C'), P(9, 'Pontus Holmberg', 'C'), P(10, 'Conor Geekie', 'C'), P(11, 'Jeffrey Viel', 'LW'),
    P(12, 'J.J. Moser', 'D'), P(13, 'John Carlson', 'D'), P(14, 'Ryan McDonagh', 'D'), P(15, 'Erik Cernak', 'D'), P(16, 'Victor Hedman', 'D'), P(17, 'Max Crozier', 'D'),
    P(19, 'Andrei Vasilevskiy', 'G'), P(20, 'Jonas Johansson', 'G'), P(21, 'Oliver Ekman-Larsson', 'D'), P(22, 'Troy Stecher', 'D')];
  const top = 'Goncalves-Point-Kucherov\nHagel-Cirelli-Guentzel\nMikheyev-Girgensons-Holmberg';
  const pairs = 'Moser-Carlson\nMcDonagh-Cernak\nHedman-Crozier';

  test('the goalie pair after three forward lines is not a fourth line', () => {
    for (const row of ['Vasilevskiy-Johansson', 'Vasilevskiy - Johansson']) {
      const lines = parseLineTweet(`${top}\n${pairs}\n${row}`, TBL);
      expect(lines.forwards).toHaveLength(3);
      expect(linesToPlayers(lines)['andrei vasilevskiy']).toBeUndefined();
    }
    // The two-forward line of an 11-forward night still reads.
    expect(parseLineTweet(`${top}\nGeekie-Viel\n${pairs}\nVasilevskiy-Johansson`, TBL).forwards[3].map((p) => p.name)).toEqual(['Conor Geekie', 'Jeffrey Viel']);
  });

  test('two names the roster does not know are not joined into one skater to make a short line', () => {
    for (const row of ['Geekie-Duke-Finley', 'Geekie - Duke - Finley', 'Duke-Finley-Geekie']) {
      const lines = parseLineTweet(`${top}\n${row}\n${pairs}`, TBL);
      expect(lines.forwards).toHaveLength(3);
      expect(linesToPlayers(lines)['duke finley']).toBeUndefined();
    }
    // A hyphenated surname the roster knows is still re-joined.
    expect(parseLineTweet(`${top}\nGeekie-Viel\nEkman-Larsson-Stecher\n${pairs}`, TBL).defense[0].map((p) => p.name)).toEqual(['Oliver Ekman-Larsson', 'Troy Stecher']);
  });
});

test('"flipped X and Y … sticking with it" is a swap: nobody else moves (BOS, 2026-12-30: Pastrnak drawn LW2)', () => {
  const p = (id, name, pos) => ({ id, name, pos, team: 'BOS' });
  const BOS = [p(1, 'Morgan Geekie', 'LW'), p(2, 'Pavel Zacha', 'C'), p(3, 'David Pastrnak', 'RW'), p(4, 'JJ Peterka', 'RW'), p(5, 'Matthew Poitras', 'C'), p(6, 'Marat Khusnutdinov', 'C'), p(7, 'Casey Mittelstadt', 'C'), p(8, 'Fraser Minten', 'C'), p(9, 'James Hagens', 'C')];
  const warmup = parseLineTweet('Bruins lines in warmups:\nGeekie-Zacha-Pastrnak\nPeterka-Poitras-Khusnutdinov\nMittelstadt-Minten-Hagens', BOS);
  const groups = parseLineChanges('Sturm flipped Geekie and Peterka late in the first, and is sticking with it in the second.', BOS);
  expect(groups.map((g) => g.kind)).toEqual(['swap']);
  expect(names(applyLineChanges(warmup, groups).forwards).slice(0, 2)).toEqual([['JJ Peterka', 'Pavel Zacha', 'David Pastrnak'], ['Morgan Geekie', 'Matthew Poitras', 'Marat Khusnutdinov']]);
  expect(parseLineChanges('Peterka flips up with rookie center Poitras.', BOS).map((g) => g.kind || 'mates')).toEqual(['mates']);
});

describe('a change sentence that only sounds like a swap, or whose label says "out"', () => {
  test('"X switches to the wing with Y" / "X flips up with Y" are linemates, "X and Y flip" a swap', () => {
    expect(parseLineChanges('Line changes: Gritsyuk switches to the wing with Hischier.', NJD).map((g) => g.kind || 'mates')).toEqual(['mates']);
    expect(parseLineChanges('Line changes: Mercer flips up to the top line with Meier.', NJD).map((g) => g.kind || 'mates')).toEqual(['mates']);
    expect(parseLineChanges('Line change: Siegenthaler and Dillon flip.', NJD).map((g) => g.kind)).toEqual(['swap']);
    expect(parseLineChanges('Line change: Mercer and Bratt switch spots.', NJD).map((g) => g.kind)).toEqual(['swap']);
    // Linemates: Meier keeps the top line and Mercer joins it.
    expect(names(apply('Line changes: Mercer flips up to the top line with Meier.').forwards)[0]).toContain('Timo Meier');
  });
  test('a label that merely contains "out" is no scratch list', () => {
    expect(parseLineChanges('Line changes coming out of the timeout: Gritsyuk with Hischier and Noesen.', NJD)).toHaveLength(1);
    expect(parseLineChanges('Line changes for tonight.\nOut: Gritsyuk, Lombardi', NJD) || []).toHaveLength(0);
    expect(parseLineChanges('Line changes for tonight.\nHealthy scratches: Gritsyuk, Lombardi', NJD) || []).toHaveLength(0);
  });
});

