import { describe, expect, test } from '@jest/globals';
import { fitTeamSlots, prevSlotsFromRows, pickRead, numberAsPlayed } from '../lib/nhl-data/slot-fit';
import { usualLine } from '../lib/nhl-data/picks-pure';
import { gradeRow } from '../lib/nhl-data/scorecard';
import { applyPositions, completeMissingUnits } from '../lib/nhl-data/positions';
import { parseLineTweet, rosterMatcher, linesToPlayers } from '../lib/nhl-data/gamedaytweets';
import { ROW_FIELDS } from '../lib/nhl-data/ingest';

// A dressed skater as the box score stores him (`pos` the roster code, minutes as decimals).
const sk = (id, name, pos, toi = 15) => ({ id, name, team: 'T', pos, toi });
// A snapshot entry.
const at = (name, pos, line, extra = {}) => ({ name, pos, line, ...extra });
const players = (list) => Object.fromEntries(list.map((p) => [p.name.toLowerCase(), p]));
const slotOf = (fit, s) => { const v = fit.get(s); return v ? `${v.pos}${v.line ?? ''}${v.fix ? `:${v.fix}` : ''}` : null; };

// Twelve forwards and six defensemen, read whole, as the base for each case.
const FWDS = ['Lw1', 'Ce1', 'Rw1', 'Lw2', 'Ce2', 'Rw2', 'Lw3', 'Ce3', 'Rw3', 'Lw4', 'Ce4', 'Rw4'];
const team = () => [
  ...FWDS.map((n, i) => sk(i + 1, `Fwd ${n}`, n.startsWith('Ce') ? 'C' : 'LW', 20 - Math.floor(i / 3) * 3)),
  ...[1, 2, 3, 4, 5, 6].map((n) => sk(100 + n, `Def D${n}`, 'D', 24 - Math.ceil(n / 2) * 3)),
];
const read = () => [
  ...FWDS.map((n) => at(`Fwd ${n}`, { Lw: 'LW', Ce: 'C', Rw: 'RW' }[n.slice(0, 2)], Number(n[2]))),
  ...[1, 2, 3, 4, 5, 6].map((n) => at(`Def D${n}`, 'D', Math.ceil(n / 2))),
];

describe('the box score settles the read (fitTeamSlots)', () => {
  test('a read that matches who dressed stands as read', () => {
    const t = team();
    const fit = fitTeamSlots(t, players(read()));
    expect(t.map((s) => slotOf(fit, s))).toEqual([...FWDS.map((n) => `${{ Lw: 'LW', Ce: 'C', Rw: 'RW' }[n.slice(0, 2)]}${n[2]}`), 'D1', 'D1', 'D2', 'D2', 'D3', 'D3']);
  });

  test('a name the read could not tie to the roster takes his seat by the box score\'s names', () => {
    // NYI 2026-12-11: "Pageau" at C3, Jean-Gabriel Pageau marked out; SEA 2026-12-12: "Oscar Fisker Mølgaard";
    // MIN 2026-12-05: "M.Foligno"; DET 2026-11: "MBN" for Michael Brandsegg-Nygård; VAN 2026-10-11: "Hroenk" for Hronek.
    const t = team();
    const names = [[t[7], 'Jean-Gabriel Pageau', 'Pageau'], [t[10], 'Oscar Fisker Molgaard', 'Oscar Fisker Mølgaard'], [t[6], 'Marcus Foligno', 'M.Foligno'], [t[0], 'Michael Brandsegg-Nygård', 'MBN'], [t[12], 'Filip Hronek', 'Hroenk']];
    const r = read();
    for (const [s, full, written] of names) { const e = r.find((x) => x.name === s.name); e.name = written; s.name = full; }
    const fit = fitTeamSlots(t, players(r));
    expect(names.map(([s]) => slotOf(fit, s))).toEqual(['C3:name', 'C4:name', 'LW3:name', 'LW1:name', 'D1:name']);
  });

  test('a late change takes the seat of the skater listed who did not dress', () => {
    const t = team();
    t[5] = sk(55, 'Late Scratch In', 'C', 16);           // dressed instead of Fwd Rw2
    const fit = fitTeamSlots(t, players(read()));
    expect(slotOf(fit, t[5])).toBe('RW2:swap');
  });

  test('a pair the read dropped whole goes in where its ice time puts it, the read\'s pairs keeping their order', () => {
    // COL 2026-12-12: Kulak - Malinski and Juulsen - Burns read; Makar 28:38 and Toews 23:14 dressed, out of the read.
    const t = [...team().slice(0, 12), sk(201, 'Brett Kulak', 'D', 19.7), sk(202, 'Sam Malinski', 'D', 18.4), sk(203, 'Noah Juulsen', 'D', 9.7), sk(204, 'Brent Burns', 'D', 14.4), sk(205, 'Cale Makar', 'D', 28.6), sk(206, 'Devon Toews', 'D', 23.2)];
    const r = [...read().slice(0, 12), at('Brett Kulak', 'D', 1), at('Sam Malinski', 'D', 1), at('Noah Juulsen', 'D', 2), at('Brent Burns', 'D', 2), at('Cale Makar', 'D', null, { inLineup: false }), at('Devon Toews', 'D', null, { inLineup: false })];
    const fit = fitTeamSlots(t, players(r));
    expect(t.slice(12).map((s) => slotOf(fit, s))).toEqual(['D2:order', 'D2:order', 'D3:order', 'D3:order', 'D1:short', 'D1:short']);
  });

  test('a seat carried from an old lineup whose skater did not dress is empty, not a late change', () => {
    const t = team();
    const r = read();
    r.find((x) => x.name === 'Def D5').carried = true;
    r.find((x) => x.name === 'Def D6').carried = true;
    t[16] = sk(301, 'New One', 'D', 20); t[17] = sk(302, 'New Two', 'D', 19);   // the third pair's seats were carried; two others dressed
    const fit = fitTeamSlots(t, players(r));
    // Their ice time puts them above the second pair (18 minutes).
    expect([slotOf(fit, t[16]), slotOf(fit, t[17]), slotOf(fit, t[14])]).toEqual(['D2:short', 'D2:short', 'D3:order']);
  });

  test('a defenseman the writers had up front keeps the forward seat when the defense is full without him', () => {
    // TBL 2026-12-13: "Hedman stays up front", Mikheyev-Girgensons-Hedman; seven defensemen dressed.
    const t = team();
    t[5] = sk(77, 'Victor Hedman', 'D', 15.9);
    const r = read();
    r.find((x) => x.name === 'Fwd Rw2').name = 'Victor Hedman';
    expect(slotOf(fitTeamSlots(t, players(r)), t[5])).toBe('RW2:group');
    // A forward read on a pair while the forwards are short of him is a misread: he goes back to a forward seat.
    const u = team();
    const r2 = read().filter((x) => x.name !== 'Fwd Lw4');
    r2.find((x) => x.name === 'Def D6').name = 'Fwd Lw4';
    u[17] = sk(106, 'Def D6', 'D', 15);
    const fit = fitTeamSlots(u, players(r2));
    expect([slotOf(fit, u[9]), slotOf(fit, u[17])]).toEqual(['LW4:short', 'D3:short']);
  });

  test('a group the read left out takes the previous game\'s seats; a skater new to it the seat left', () => {
    const t = team();
    const r = read().filter((x) => x.pos !== 'D');      // a forwards-only tweet
    const prev = new Map([[101, { pos: 'D', line: 2 }], [102, { pos: 'D', line: 2 }], [103, { pos: 'D', line: 1 }], [104, { pos: 'D', line: 1 }], [105, { pos: 'D', line: 3 }]]);
    const fit = fitTeamSlots(t, players(r), prev);
    expect(t.slice(12).map((s) => slotOf(fit, s))).toEqual(['D2:prev', 'D2:prev', 'D1:prev', 'D1:prev', 'D3:prev', 'D3:short']);
    // Without a previous game the group stays unread.
    expect(slotOf(fitTeamSlots(t, players(r)), t[12])).toBeNull();
  });

  test('two players of one name each get their own seat (VAN\'s Elias Pettersson, #40 C and #25 D)', () => {
    const t = team();
    t[1] = sk(8480012, 'Elias Pettersson', 'C', 20);
    t[14] = sk(8483678, 'Elias Pettersson', 'D', 18);
    const r = read().filter((x) => x.name !== 'Fwd Ce1' && x.name !== 'Def D3');
    // The snapshot keys by name: one entry, the defenseman's, on the second pair.
    r.push(at('Elias Pettersson', 'D', 2, { id: 8483678 }));
    const fit = fitTeamSlots(t, players(r));
    expect([slotOf(fit, t[1]), slotOf(fit, t[14])]).toEqual(['C1:short', 'D2']);
  });

  test('applyPositions stamps the fix and counts a changed fix', () => {
    const t = team();
    t[7].name = 'Jean-Gabriel Pageau';
    const r = read();
    r.find((x) => x.name === 'Fwd Ce3').name = 'Pageau';
    const game = { id: 5, skaters: t };
    const snap = { games: { 5: { teams: { T: { players: players(r) } } } } };
    expect(applyPositions([game], snap)).toEqual({ applied: 18, changed: 18 });
    expect(game.skaters[7]).toMatchObject({ pos: 'C', line: 3, posSource: 'lineup', slotFix: 'name', boxPos: 'C' });
    expect(game.skaters[0].slotFix).toBeUndefined();
    expect(applyPositions([game], snap)).toEqual({ applied: 18, changed: 0 });
  });
});

describe('the previous game and a second read of the tweet', () => {
  test('prevSlotsFromRows: each team\'s newest date before the game, slots only', () => {
    const row = (date, id, team, pos, line) => { const r = new Array(ROW_FIELDS.length).fill(null); Object.assign(r, { [ROW_FIELDS.indexOf('date')]: date, [ROW_FIELDS.indexOf('playerId')]: id, [ROW_FIELDS.indexOf('team')]: team, [ROW_FIELDS.indexOf('pos')]: pos, [ROW_FIELDS.indexOf('line')]: line }); return r; };
    const file = { fields: ROW_FIELDS, rows: [row('2026-12-01', 1, 'COL', 'D', 3), row('2026-12-03', 1, 'COL', 'D', 1), row('2026-12-03', 2, 'COL', 'C', null), row('2026-12-05', 1, 'COL', 'D', 2), row('2026-12-03', 9, 'NYR', 'C', 1)] };
    const prev = prevSlotsFromRows(file, '2026-12-05');
    expect(prev.COL.get(1)).toEqual({ pos: 'D', line: 1 });
    expect(prev.COL.has(2)).toBe(false);
    expect(prev.NYR.get(9)).toEqual({ pos: 'C', line: 1 });
    expect(prevSlotsFromRows(null, '2026-12-05')).toEqual({});
  });

  test('pickRead takes, per group, the read that places more skaters as written', () => {
    const t = team();
    // The stored read missed the first line (VGK, 2026-10-08, "VGK: Barbashev-Eichel-Stone"): the three below it sat a line high.
    const stored = read().filter((x) => x.pos === 'D' || x.line > 1).map((x) => (x.pos !== 'D' ? { ...x, line: x.line - 1 } : x));
    const reread = read().filter((x) => x.pos !== 'D');   // the tweet read again: four lines, no pairs
    const fit = fitTeamSlots(t, pickRead(t, players(stored), players(reread)));
    const whole = fitTeamSlots(t, players(read()));
    expect(t.map((s) => slotOf(fit, s))).toEqual(t.map((s) => slotOf(whole, s)));
    expect(pickRead(t, players(read()), players(reread))).toBeNull();
  });
});

describe('a pair or a line the read left out whole, before the game (completeMissingUnits)', () => {
  // The snapshot's shape: roster keys, the read's slots, the rest of the roster inLineup false.
  const snap = (entries) => Object.fromEntries(entries.map((e) => [e.name.toLowerCase(), { ...e }]));
  test('COL, 2026-12-12: Daily Faceoff lends Toews - Makar and its order stands', () => {
    const tonight = snap([
      ...read().slice(0, 12),
      at('Brett Kulak', 'D', 1), at('Sam Malinski', 'D', 1), at('Noah Juulsen', 'D', 2), at('Brent Burns', 'D', 2),
      at('Cale Makar', 'D', null, { inLineup: false }), at('Devon Toews', 'D', null, { inLineup: false }), at('Mike Reilly', 'D', null, { inLineup: false }),
    ]);
    const nhl = { label: 'NHL.com', players: snap([at('Brett Kulak', 'D', 1), at('Cale Makar', 'D', 1), at('Devon Toews', 'D', 2), at('Sam Malinski', 'D', 2), at('Noah Juulsen', 'D', 3), at('Brent Burns', 'D', 3)]) };
    const df = { label: 'Daily Faceoff', players: snap([at('Devon Toews', 'D', 1), at('Cale Makar', 'D', 1), at('Brett Kulak', 'D', 2), at('Sam Malinski', 'D', 2), at('Noah Juulsen', 'D', 3), at('Brent Burns', 'D', 3)]) };
    const { players: out, added } = completeMissingUnits(tonight, [nhl, df]);
    expect(['cale makar', 'devon toews', 'brett kulak', 'sam malinski', 'noah juulsen', 'brent burns'].map((k) => out[k].line)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(out['cale makar']).toMatchObject({ inLineup: true, carried: true, carriedFrom: 'Daily Faceoff' });
    expect(added).toEqual([{ group: 'D', from: 'Daily Faceoff', line: 1, names: ['Devon Toews', 'Cale Makar'] }]);
    // Out tonight: never lent.
    expect(completeMissingUnits(tonight, [df], new Set(['cale makar'])).added).toEqual([]);
  });

  test('a line lent where the read\'s lines do not match the reference takes the empty number', () => {
    const r = read().filter((x) => !/Fwd .w?4|Fwd Ce4/.test(x.name));
    const tonight = snap([...r, at('Late One', 'LW', null, { inLineup: false }), at('Late Two', 'C', null, { inLineup: false }), at('Late Three', 'RW', null, { inLineup: false })]);
    const last = { label: 'the last lineup (2026-12-10)', players: snap([at('Late One', 'LW', 1), at('Late Two', 'C', 1), at('Late Three', 'RW', 1), at('Fwd Lw1', 'LW', 3)]) };
    const { players: out, added } = completeMissingUnits(tonight, [last]);
    expect(['late one', 'late two', 'late three', 'fwd lw1'].map((k) => `${out[k].pos}${out[k].line}`)).toEqual(['LW4', 'C4', 'RW4', 'LW1']);
    expect(added[0]).toMatchObject({ group: 'F', line: 4 });
  });
});

describe('reader fixes found by the re-store', () => {
  const R = [
    ['Dylan Holloway', 'LW'], ['Robert Thomas', 'C'], ['Jimmy Snuggerud', 'RW'], ['Pavel Buchnevich', 'LW'], ['Mason McTavish', 'C'], ['Connor McMichael', 'RW'],
    ['Jake Neighbours', 'LW'], ['Dalibor Dvorsky', 'C'], ['Jonatan Berggren', 'RW'], ['Zach Dean', 'LW'], ['Pius Suter', 'C'], ['Dillon Dube', 'RW'],
    ['Philip Broberg', 'D'], ['Adam Jiricek', 'D'], ['Theo Lindstein', 'D'], ['Colton Parayko', 'D'], ['Cam Fowler', 'D'], ['Brandon Carlo', 'D'],
  ].map(([name, pos], i) => ({ id: i + 1, name, pos }));
  test('a team code before the first line and the link after the last are not part of the lines (STL, 2026-10-03)', () => {
    const text = 'STL: Holloway - Thomas - Snuggerud\nBuchnevich - McTavish - McMichael\nNeighbours - Dvorsky - Berggren\nDean - Suter - Dube\nDefense\nBroberg - Jiricek\nLindstein - Parayko\nFowler - Carlo https://t.co/dIGYdR7EPG';
    const p = linesToPlayers(parseLineTweet(text, R));
    expect(p['dylan holloway']).toMatchObject({ pos: 'LW', line: 1 });
    expect(p['zach dean']).toMatchObject({ pos: 'LW', line: 4 });
    expect(p['cam fowler']).toMatchObject({ pos: 'D', line: 3 });
  });

  test('a note in brackets, a first name with the surname\'s initial, an initial joined without a stop, a stray word', () => {
    const m = rosterMatcher([
      { id: 1, name: 'Simon Holmstrom', pos: 'LW' }, { id: 2, name: 'Brady Tkachuk', pos: 'LW' }, { id: 3, name: 'Matthew Tkachuk', pos: 'RW' },
      { id: 4, name: 'Arber Xhekaj', pos: 'D' }, { id: 5, name: 'Florian Xhekaj', pos: 'LW' }, { id: 6, name: 'Ryan McLeod', pos: 'C' },
      { id: 7, name: 'Oscar Fisker Molgaard', pos: 'C' }, { id: 8, name: 'Elias Pettersson', pos: 'C' },
    ]);
    expect(['Brady T', 'Matthew T', 'AXhekaj', 'FXhekaj', 'McLeod hmmm', 'Oscar Fisker Mølgaard', 'Elias Nils Pettersson'].map((t) => m(t)?.id ?? null)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    const lines = parseLineTweet('#Isles in warmups\nHolmstrom (300th NHL game)-McLeod-Brady T\nA-B-C', [{ id: 1, name: 'Simon Holmstrom', pos: 'LW' }, { id: 6, name: 'Ryan McLeod', pos: 'C' }, { id: 2, name: 'Brady Tkachuk', pos: 'LW' }]);
    expect(lines).toBeNull(); // one line is no set of lines, but the first row read whole:
    expect(parseLineTweet('Holmstrom (300th NHL game)-McLeod-Brady T\nHolmstrom-McLeod-Brady T\nHolmstrom-McLeod-Brady T', [{ id: 1, name: 'Simon Holmstrom', pos: 'LW' }, { id: 6, name: 'Ryan McLeod', pos: 'C' }, { id: 2, name: 'Brady Tkachuk', pos: 'LW' }]).forwards[0].map((p) => p.id)).toEqual([1, 6, 2]);
  });

  test('loose matching (one game\'s dressed skaters only) takes a surname one edit off', () => {
    const dressed = [{ id: 1, name: 'Paul Cotter', pos: 'C' }, { id: 2, name: 'Filip Hronek', pos: 'D' }, { id: 3, name: 'Ridly Greig', pos: 'C' }, { id: 4, name: 'Matthew Robertson', pos: 'D' }];
    const loose = rosterMatcher(dressed, { loose: true });
    expect(['Coter', 'Hroenk', 'Grieg', 'Matthew Roberson'].map((t) => loose(t)?.id ?? null)).toEqual([1, 2, 3, 4]);
    expect(['Coter', 'Hroenk', 'Grieg'].map((t) => rosterMatcher(dressed)(t)?.id ?? null)).toEqual([null, null, null]);
  });
});

describe('the forward lines numbered as played (numberAsPlayed)', () => {
  // DAL at MTL, 2026-12-27, as listed by the writer and Daily Faceoff.
  const dal = () => [['Joel Kiviranta', 'LW', 1, 16.17], ['Roope Hintz', 'C', 1, 17.37], ['Arttu Hyry', 'RW', 1, 20.8], ['Justin Hryckowian', 'LW', 2, 21.67], ['Wyatt Johnston', 'C', 2, 21.63], ['Jamie Benn', 'RW', 2, 18.8],
    ['Oskar Bäck', 'LW', 3, 15.38], ['Sam Steel', 'C', 3, 18.63], ['David Perron', 'RW', 3, 12.25], ['Dylan Hryckowian', 'C', 4, 8.62], ['Colin Blackwell', 'RW', 4, 11.45], ['Thomas Harley', 'D', 2, 23.5], ['Esa Lindell', 'D', 1, 18.73], ['Kyle Capobianco', 'D', null, 8.47]];
  const stamp = (list) => {
    const game = { id: 7, skaters: list.map(([name, pos, , toi], i) => ({ id: i + 1, name, team: 'DAL', pos, toi })) };
    const snap = { games: { 7: { teams: { DAL: { players: Object.fromEntries(list.filter((x) => x[2]).map(([name, pos, line], i) => [name.toLowerCase(), { name, id: list.findIndex((x) => x[0] === name) + 1, pos, line }])) } } } } };
    const res = applyPositions([game], snap);
    return { game, snap, res, of: (n) => game.skaters.find((s) => s.name === n) };
  };

  test('Johnston is the C1 in Montreal, his line with him; the listed line is kept and the pairs stand', () => {
    const { game, snap, of } = stamp(dal());
    expect(of('Wyatt Johnston')).toMatchObject({ pos: 'C', line: 1, listed: 2 });
    expect([of('Justin Hryckowian').line, of('Jamie Benn').line]).toEqual([1, 1]);
    expect(of('Roope Hintz')).toMatchObject({ line: 2, listed: 1 });
    expect(of('Sam Steel').line).toBe(3);
    expect(of('Esa Lindell')).toMatchObject({ line: 1, listed: 1 });
    expect(applyPositions([game], snap).changed).toBe(0);
  });

  test('one man hurt early does not move his line; no ice time on record keeps the listed order', () => {
    const hurt = dal().map((x) => (x[0] === 'Jamie Benn' ? [x[0], x[1], x[2], 2] : x));
    expect(stamp(hurt).of('Wyatt Johnston').line).toBe(1);
    const fit = new Map([[{ toi: null }, { pos: 'C', line: 1 }], [{ toi: 15 }, { pos: 'C', line: 2 }]]);
    expect([...numberAsPlayed(fit).values()].map((v) => v.line)).toEqual([1, 2]);
  });

  test('pre-game figures and the grading read the listed line', () => {
    expect(usualLine(Array.from({ length: 6 }, () => ({ line: 1, listed: 2 })))).toBe(2);
    expect(usualLine(Array.from({ length: 6 }, () => ({ line: 3 })))).toBe(3);
    expect(gradeRow({ m: {}, s: { pos: 'C', line: 1, listed: 2 } }).slot).toBe('C2');
  });
});
