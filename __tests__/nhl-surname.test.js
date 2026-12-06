// A lineup name that is only a surname (Vincent, 2026-12-06, the Dallas rink of 2026-12-05: "Also he played"). The
// lines tweet read "Hryckowian-Johnston-Rantanen"; the capture kept "Hryckowian" with no id, and the rink, matching
// the box score by id or by full name, printed "did not play" over his 16:22 and two shots.
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { surnameMatcher } = require('@/lib/nhl-data/model-key');
const { Rink } = require('@/components/nhl/Rink');

const DAL = [
  { id: 8484829, name: 'Justin Hryckowian' },
  { id: 8477492, name: 'Mikko Rantanen' },
  { id: 8481542, name: 'Wyatt Johnston' },
  { id: 8475794, name: 'Jamie Benn' },
  { id: 8470000, name: 'Ryan Nugent-Hopkins' },
  { id: 8470001, name: 'Sam Smith' },
  { id: 8470002, name: 'Joe Smith' },
];

test('a bare surname, an initial and a surname, a double surname: the one player of the team it names', () => {
  const m = surnameMatcher(DAL);
  expect(m('Hryckowian')?.id).toBe(8484829);
  expect(m('J. Hryckowian')?.id).toBe(8484829);
  expect(m('hryckowian')?.id).toBe(8484829);
  expect(m('Nugent-Hopkins')?.id).toBe(8470000);
  expect(m('S. Smith')?.id).toBe(8470001);
});

test('no guess: two players who share it, a wrong initial, a full name, a part of a surname, nothing', () => {
  const m = surnameMatcher(DAL);
  expect(m('Smith')).toBeNull();
  expect(m('M. Hryckowian')).toBeNull();
  expect(m('Jake Smith')).toBeNull();
  expect(m('Justin Hryckowian')).toBeNull();   // a full name is matched exactly where it is read, not here
  expect(m('Hopkins')?.id).toBe(8470000);       // the last word of a double surname is still his alone
  expect(m('kowian')).toBeNull();
  expect(m('')).toBeNull();
  expect(m(null)).toBeNull();
  expect(surnameMatcher(null)('Hryckowian')).toBeNull();
  // The same player listed twice (on the roster and with stored games) is one player.
  expect(surnameMatcher([...DAL, { id: 8484829, name: 'Justin Hryckowian' }])('Hryckowian')?.id).toBe(8484829);
});

test('the rink: a chip with only his surname and no id takes his box-score line, not "did not play"', () => {
  const chip = (over) => ({ id: null, number: null, name: 'Hryckowian', team: 'DAL', opp: 'VAN', venue: 'A', pos: 'LW', line: 2, inLineup: true, gp: 29, sog: 1.6, g: 0.2, model: null, ...over });
  const side = (skaters) => ({ team: 'DAL', opp: 'VAN', venue: 'A', source: 'lineup', skaters, defense: {}, propfinder: null, lines: null, allows: null });
  const log = { score: { away: 3, home: 2 }, skaters: [
    { id: 8484829, name: 'Justin Hryckowian', team: 'DAL', pos: 'C', sog: 2, g: 0, a: 0, toi: 16.37 },
    { id: 8470001, name: 'Sam Smith', team: 'DAL', pos: 'D', sog: 1, g: 0, a: 0, toi: 18 },
    { id: 8470002, name: 'Joe Smith', team: 'DAL', pos: 'D', sog: 0, g: 0, a: 1, toi: 17 },
    { id: 9999999, name: 'Other Hryckowian', team: 'VAN', pos: 'C', sog: 5, g: 1, a: 0, toi: 15 },
  ] };
  const titleOf = (html, name) => (html.match(new RegExp(`title="${name} · [^"]*"`)) || [''])[0];
  const html = renderToStaticMarkup(React.createElement(Rink, { side: side([chip({}), chip({ name: 'Smith', pos: 'D', line: 1 })]), teamCount: 32, log }));
  expect(titleOf(html, 'Hryckowian')).toContain('played: 2 SOG, 0 G, 0 A');
  // Two Smiths on Dallas: no guess.
  expect(titleOf(html, 'Smith')).toContain('did not play');
  // A chip with an id is read by its id alone: absent from the box score, he did not play.
  const scratched = renderToStaticMarkup(React.createElement(Rink, { side: side([chip({ id: 8475794, name: 'Benn' })]), teamCount: 32, log }));
  expect(titleOf(scratched, 'Benn')).toContain('did not play');
});
