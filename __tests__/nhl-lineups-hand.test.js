/** @jest-environment node */
// NJD at BUF, 2026-12-26: a handwritten note in a photo, with prose bullets that change an older lineup.
import { latestTeamLines, parseLineTweet, splitNames } from '../lib/nhl-data/gamedaytweets';
import HAND from '../lib/nhl-data/hand-lines.json';

const P = (pos, ...names) => names.map((name, i) => ({ id: pos.charCodeAt(0) * 1000 + i, name, pos }));
const NJD = [
  ...P('LW', 'Timo Meier', 'Arseny Gritsyuk', 'Anthony Mantha', 'Jesper Boqvist'),
  ...P('C', 'Jack Hughes', 'Nico Hischier', 'Evan Rodrigues', 'Amadeus Lombardi', 'Cody Glass'),
  ...P('RW', 'Connor Brown', 'Luke Evangelista', 'Jesper Bratt', 'Lenni Hameenaho', 'Stefan Noesen'),
  ...P('D', 'Jonas Siegenthaler', 'Luke Hughes', 'Anton Silaev', 'Dougie Hamilton', 'Declan Chisholm', 'Brenden Dillon'),
];
const BASE = ['Meier - Hughes - Brown', 'Gritsyuk - Hischier - Evangelista', 'Mantha - Rodrigues - Bratt', 'Boqvist - Lombardi - Glass', 'Siegenthaler - Hughes', 'Silaev - Hamilton', 'Chisholm - Dillon'].join('<br>');
const PROSE = ['#NJDevils are mixing up their lines tonight against the Sabres.', 'Here’s a look from morning skate:', '• Jesper Bratt is reunited with Jack', '• Brown with Boqvist and Rodrigues', '• Noesen back in with Glass out', '• D stays the same', 'Hellebuyck starts.'].join('<br>');
const block = (id, text) => `<blockquote class="tweet full-sized-tweet"><p><a class="handle">@amandacstein</a>${text}</p><a href="https://x.com/GameDayLines/status/${id}">Dec 26, 2026</a></blockquote>`;
const page = (id) => block(id, PROSE) + block('2133719650420817927', BASE);
const rows = (r) => { const o = {}; for (const p of Object.values(r.players)) if (p.pos !== 'D') (o[p.line] = o[p.line] || []).push(p.name.split(' ').pop()); return Object.values(o).map((l) => l.sort().join(' ')); };

test('the prose alone gives the four lines: with Jack, and Noesen in with Glass out', () => {
  const r = latestTeamLines(page('2136878631087407523'), NJD);
  expect(r.meta.changed).toBe(1);
  expect(rows(r)).toEqual(['Bratt Hughes Meier', 'Evangelista Gritsyuk Hischier', 'Boqvist Brown Rodrigues', 'Lombardi Mantha Noesen']);
});
test('the note typed in stands ahead of the prose, slots and pairs in full', () => {
  const r = latestTeamLines(page('2136878631087407522'), NJD);
  expect(r).toMatchObject({ forwards: 4, pairs: 3, matched: 18 });
  expect(r.meta.changed).toBeUndefined();
  expect(r.players['stefan noesen']).toMatchObject({ pos: 'RW', line: 4 });
  expect(r.players['jack hughes']).toMatchObject({ pos: 'C', line: 1 });
  expect(r.players['luke hughes']).toMatchObject({ pos: 'D', line: 1 });
});
test('every typed entry is keyed by a tweet id and holds full lines', () => {
  for (const [id, e] of Object.entries(HAND)) { expect(id).toMatch(/^\d+$/); expect(e.lines).toHaveLength(7); }
  expect(parseLineTweet(HAND['2136878631087407522'].lines.join('\n'), NJD).forwards).toHaveLength(4);
});

test('a dash with a space on one side splits beside a spaced one (FLA, 2026-12-26); a hyphenated name stays whole', () => {
  expect(splitNames('B. Tkachuk- Barkov - Reinhart')).toEqual(['B. Tkachuk', 'Barkov', 'Reinhart']);
  expect(splitNames('Ekman-Larsson - Stecher')).toEqual(['Ekman-Larsson', 'Stecher']);
});
