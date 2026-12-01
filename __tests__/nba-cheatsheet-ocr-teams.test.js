import { describe, expect, test } from '@jest/globals';
import { parseTiles, parseNbaPages } from '../lib/nba/cheatsheet-ocr';
import { buildBoard } from '../lib/nba/picks';
import page1 from './fixtures/ocr-nba-page1.json';
import suns from './fixtures/ocr-nba-suns-okc.json';

const roster = (list) => list.map((s) => { const [name, team, pos] = s.split('|'); return { name, team, pos }; });

describe('whose tiles a column holds', () => {
  // The 2026-10-26 sheet captions each grid "<the column's team>'s defense allows:": the tiles are what the OTHER
  // column's players face.
  const ROSTER = roster(['Devin Booker|PHX|PG', 'Miles Bridges|PHX|F', 'Dillon Brooks|PHX|F', 'Jalen Green|PHX|G', 'Shai Gilgeous-Alexander|OKC|PG', 'Chet Holmgren|OKC|C', 'Ajay Mitchell|OKC|G', 'Cason Wallace|OKC|G']);
  const games = [{ id: 'g1', date: '2026-10-27T00:00Z', away: 'PHX', home: 'OKC', state: 'pre', final: false }];
  const sheet = parseNbaPages(suns.pages, { roster: ROSTER, schedule: games });
  test('the caption names the column\'s own team, and its tiles are filed for the other side', () => {
    const caption = (words) => words.filter((w) => w.y1 > 250 && w.y1 < 290).map((w) => w.text).join(' ');
    expect(caption(suns.pages[0].left)).toMatch(/Phoenix.*defense.*allows/);
    expect(caption(suns.pages[0].right)).toMatch(/Thunder.*defense.*allows/);
    expect(sheet.games).toEqual([{ page: 1, teams: ['PHX', 'OKC'] }]);
    expect(sheet.meta.oppRanks.OKC.PG).toEqual({ pts: 16, reb: 11, ast: 19, tpm: 14 });   // Phoenix's defense: what OKC's guards face
    expect(sheet.meta.oppRanks.PHX.PG).toEqual({ pts: 30, reb: 26, ast: 29, tpm: 27 });   // Oklahoma City's defense: what Booker faces
  });
  test('on the board each side reads its opponent\'s defense', () => {
    const b = buildBoard({ date: '2026-10-26', season: 2026, games, sheets: [{ id: 's1', fileName: 'nba_20261026.pdf', at: '2026-10-26T15:00:00Z', rows: sheet.rows, meta: sheet.meta }], pf: null, results: {} });
    expect(b.games[0].sides.PHX.allowed.rows.PG.pts.sheet).toBe(30);
    expect(b.games[0].sides.OKC.allowed.rows.PG.pts.sheet).toBe(16);
  });
});

describe('a column named for a team that is not on the page\'s game', () => {
  test('the schedule sets the pairing when the roster lacks one side (a nearby night\'s pull)', () => {
    // No Piston on the roster: "Duncan Robinson" and "Ausar Thompson" match a Knick and a Rocket by their last names.
    const ROSTER = roster(['Payton Pritchard|BOS|PG', 'Neemias Queta|BOS|C', 'Sam Hauser|BOS|SF', 'Baylor Scheierman|BOS|SG', 'Devin Carter|BOS|G', 'Jaylen Brown|BOS|SF', 'Jalen Brunson|NY|PG', 'Mitchell Robinson|NY|C', 'Josh Hart|NY|SG', 'Amen Thompson|HOU|SF', 'Fred VanVleet|HOU|PG', 'Alperen Sengun|HOU|C']);
    const schedule = [{ away: 'BOS', home: 'DET' }, { away: 'NY', home: 'HOU' }];
    const { rows, games, meta } = parseNbaPages([page1], { roster: ROSTER, schedule });
    expect(games).toEqual([{ page: 1, teams: ['BOS', 'DET'] }]);
    expect(rows.filter((r) => r.team === 'NY' || r.team === 'HOU')).toEqual([]);
    expect(rows.filter((r) => r.team === 'DET').map((r) => r.player)).toEqual(expect.arrayContaining(['Cade Cunningham', 'Duncan Robinson', 'Ausar Thompson']));
    expect(Object.keys(meta.oppRanks).sort()).toEqual(['BOS', 'DET']);
    // Without a schedule the roster's naming stands, as before.
    expect(parseNbaPages([page1], { roster: ROSTER }).games[0].teams[0]).toBe('BOS');
  });
});

describe('the tiles\' misread ranks', () => {
  const grid = (ranks) => ranks.flatMap((row, ri) => row.map((text, ci) => ({ text, x: 80 + ci * 250, x1: 150 + ci * 250, y: 300 + ri * 150, y1: 352 + ri * 150, conf: 90 })));
  test('"[St", "{ists", "31d)" and "231d" are read where they sit', () => {
    const tiles = parseTiles(grid([['6th', '31d)', '5th', 'dst'], ['16th', '231d', '11th', 'IST:'], ['17th', '14th', '5th', '[St'], ['10th', '11th', '4th', '{ists'], ['27th', '29th', '27th', '[St']]), { below: 1131 });
    expect(tiles.PG).toEqual({ pts: 6, reb: 3, ast: 5, tpm: 1 });
    expect(tiles.SG).toEqual({ pts: 16, reb: 23, ast: 11, tpm: 1 });
    expect([tiles.SF.tpm, tiles.PF.tpm, tiles.C.tpm]).toEqual([1, 1, 1]);
  });
  test('a whole column of them does not lose the team\'s grid', () => {
    const tiles = parseTiles(grid([['6th', '3rd', '5th', '[St'], ['16th', '20th', '11th', '{ists'], ['17th', '14th', '5th', '[St'], ['10th', '11th', '4th', '{ists'], ['27th', '29th', '27th', '[St']]), { below: 1131 });
    expect(Object.values(tiles).reduce((s, r) => s + Object.keys(r).length, 0)).toBe(20);
  });
  test('both real pages keep their tiles', () => {
    const count = (words) => Object.values(parseTiles(words, { below: 1000 })).reduce((s, r) => s + Object.keys(r).length, 0);
    expect(count(page1.left.filter((w) => w.y1 < 1000))).toBe(20);
    expect(count(suns.pages[0].left)).toBeGreaterThanOrEqual(19);
    expect(count(suns.pages[0].right)).toBeGreaterThanOrEqual(19);
  });
});
