import { describe, expect, test } from '@jest/globals';
import fixture from './fixtures/propfinder-nhl-odds.json';
import {
  GAP_RULES, GAP_BOOKS, slimItem, quotesOf, fairOf, flagsOf, bandOf, comparable, mainLineOf, matchQuotes, mergeGapLog, patternRead, patternMarkOf,
  pullDecision, failedHealth, isOpen, rowOfFlag, booksAtFlag, americanOf, median,
} from '@/lib/nhl-data/price-gap-pure';
import { noVigOf } from '@/lib/picks/mispriced';

const T0 = Date.parse('2026-12-26T17:00:00Z');
const MIN = 60 * 1000;
const START = '2026-12-27T00:00:00Z';   // 7 PM ET
const game = (over = {}) => ({ id: 1, away: 'BUF', home: 'PIT', startTimeUTC: START, state: 'FUT', ...over });
const four = { DraftKings: [-110, -110], BetMGM: [-112, -108], Caesars: [-108, -112], Fanatics: [-110, -110] };
const quote = (books, over = {}) => ({ gameId: 1, id: 87, name: 'Sidney Crosby', team: 'PIT', opp: 'BUF', market: 'sog', line: 2.5, mains: 3, books, ...over });
const seenOf = (qs) => { const s = {}; for (const q of qs) for (const b of Object.keys(q.books)) s[b] = (s[b] || 0) + 1; return s; };
const merge = (prev, qs, now, g = [game()], seen = seenOf(qs)) => mergeGapLog(prev, qs, { now, date: '2026-12-26', schedule: g, seen });

describe('the quotes, off PropFinder’s own items (the probe of 2026-12-22)', () => {
  const quotes = quotesOf(fixture.items.map(slimItem));
  const names = new Set(quotes.flatMap((q) => Object.keys(q.books)));
  test('pick’em products, the stale exchange and the names that repeat another book are out', () => {
    const sent = new Set(fixture.items.map((x) => x.sportsbook));
    for (const b of ['PrizePicks', 'bwin', 'William Hill']) { expect(sent.has(b)).toBe(true); expect(names.has(b)).toBe(false); }
    expect(names.has('FanDuel')).toBe(true);
  });
  test('a line is its own: over 2.5 and over 3.5 are never one quote, a 1.5 goals line is not the anytime price', () => {
    const rust = quotes.filter((q) => q.name === 'Bryan Rust' && q.market === 'sog').map((q) => q.line).sort();
    expect(new Set(rust).size).toBe(rust.length);
    expect(rust.length).toBeGreaterThan(1);
    expect(fixture.items.some((x) => x.market === 'Player Goals' && x.points === 1.5)).toBe(true);
    expect(quotes.filter((q) => q.market === 'goal').every((q) => q.line === 0.5)).toBe(true);
  });
  test('the players and the game are tied to the NHL’s; the goalie, not in the stored props, by name; a stranger is counted', () => {
    const players = { 1: { id: 1, name: 'Bryan Rust', team: 'PIT', pos: 'RW' }, 2: { id: 2, name: 'Sidney Crosby', team: 'PIT', pos: 'C' }, 3: { id: 3, name: 'Sergei Murashov', team: 'PIT', pos: 'G' }, 4: { id: 4, name: 'Tage Thompson', team: 'BUF', pos: 'C' } };
    const pf = quotes[0].game;
    const all = [...quotes, { ...quotes[0], pf: 'x1', name: 'Tage Thompson' }, { ...quotes[0], pf: 'x2', name: 'Nobody Known' }];
    const m = matchQuotes(all, { schedule: [game()], players, known: [] });
    expect(m.unmatched).toEqual(['Nobody Known']);
    expect(new Set(m.quotes.map((q) => q.name))).toEqual(new Set(['Bryan Rust', 'Sidney Crosby', 'Sergei Murashov', 'Tage Thompson']));
    expect(m.quotes.every((q) => q.gameId === 1 && q.game === pf)).toBe(true);
    // The same teams' players against someone else (another date's game) tie to nothing.
    expect(matchQuotes(all, { schedule: [game({ home: 'NYR' })], players, known: [] }).quotes).toEqual([]);
  });
  test('two players of one name on a team are told apart by the stored position, or left unmatched', () => {
    const players = { 1: { id: 1, name: 'Elias Pettersson', team: 'VAN', pos: 'C' }, 2: { id: 2, name: 'Elias Pettersson', team: 'VAN', pos: 'D' }, 3: { id: 3, name: 'Kirill Kaprizov', team: 'MIN', pos: 'LW' } };
    const q = (pf, name) => ({ pf, name, game: 'g', market: 'sog', line: 2.5, mains: 1, books: four });
    const schedule = [game({ away: 'MIN', home: 'VAN' })];
    const known = [{ pfId: 'p', name: 'Elias Pettersson', team: 'VAN', pos: 'D' }];
    expect(matchQuotes([q('p', 'Elias Pettersson'), q('k', 'Kirill Kaprizov')], { schedule, players, known }).quotes.map((x) => x.id)).toEqual([2, 3]);
    expect(matchQuotes([q('p', 'Elias Pettersson'), q('k', 'Kirill Kaprizov')], { schedule, players, known: [] }).unmatched).toEqual(['Elias Pettersson']);
  });
});

describe('the fair price', () => {
  test('the tested book is never in its own fair price', () => {
    const books = { ...four, FanDuel: [150, -190] };
    const f = flagsOf(quote(books)).find((x) => x.book === 'FanDuel');
    expect(f.fair).toBe(median(Object.values(four).map(([o, u]) => noVigOf(o, u))));
    expect(f.n).toBe(4);
    // Its own price moving changes nothing in what it is held against.
    expect(flagsOf(quote({ ...four, FanDuel: [120, 300] })).find((x) => x.book === 'FanDuel' && x.side === 'over').fair).toBe(f.fair);
  });
  test('fewer than three other two-sided books: no fair price and no flag', () => {
    const books = { DraftKings: [-110, -110], BetMGM: [-110, -110], FanDuel: [300, null], Caesars: [-110, null] };
    expect(fairOf(books, 'FanDuel')).toEqual({ p: null, n: 2 });
    expect(flagsOf(quote(books))).toEqual([]);
    expect(comparable(quote(books))).toBeNull();
  });
  test('pick’em, stale and copied books never count, whoever hands them in', () => {
    expect(fairOf({ DraftKings: [-110, -110], BetMGM: [-110, -110], PrizePicks: [-120, -120], Polymarket: [-110, -110], Borgata: [-110, -110] }).n).toBe(2);
  });
  test('a book no US bet can be placed at counts in the fair price and is never flagged', () => {
    const books = { DraftKings: [-110, -110], BetMGM: [-110, -110], Caesars: [-110, -110], Pinnacle: [200, -250] };
    expect(fairOf(books).n).toBe(4);
    expect(flagsOf(quote(books)).some((f) => f.book === 'Pinnacle')).toBe(false);
  });
  test('the bands: under 2% nothing, 2 to under 3 watch, 3 to 10 gap, over 10 check', () => {
    expect([0.0199, 0.02, 0.0299, 0.03, 0.1, 0.1001].map((v) => bandOf(v))).toEqual([null, 'watch', 'watch', 'gap', 'gap', 'check']);
    expect(Object.isFrozen(GAP_RULES) && Object.isFrozen(GAP_RULES.verdict)).toBe(true);
    expect([americanOf(0.4), americanOf(0.6), americanOf(null)]).toEqual([150, -150, null]);
  });
  test('a one-sided goal price never shows a fair chance or a value', () => {
    const books = { FanDuel: [400, null], DraftKings: [300, null], BetMGM: [310, null], Caesars: [290, null], Novig: [320, -400] };
    const fs = flagsOf(quote(books, { market: 'goal', line: 0.5 }));
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ book: 'FanDuel', kind: 'one', band: 'outlier', fair: null, ev: null });
    expect(flagsOf(quote(books))).toEqual([]);   // shots have no such read
    const { log } = merge(null, [quote(books, { market: 'goal', line: 0.5 })], T0);
    expect(log.flags[0]).not.toHaveProperty('ev');
    expect(log.flags[0]).not.toHaveProperty('fair');
  });
  test('the main line: the one most books flag', () => {
    expect(mainLineOf([quote(four, { line: 1.5, mains: 2 }), quote(four, { line: 2.5, mains: 9 }), quote(four, { line: 3.5, mains: 0 })])).toBe(2.5);
  });
  test('the model’s five books are left alone', () => {
    const { bookOddsPath } = require('@/lib/nhl-data/propfinder-api');
    expect(bookOddsPath()).toBe('/NHL/odds?sportsbooks=draftkings&sportsbooks=fanduel&sportsbooks=betmgm&sportsbooks=caesars&sportsbooks=fanatics');
    expect(GAP_BOOKS).toHaveLength(17);
  });
});

describe('the log', () => {
  const books = { ...four, FanDuel: [118, -140] };
  test('a flag keeps its first price, however good a later one is, and says whether it held', () => {
    const a = merge(null, [quote(books)], T0).log;
    expect(a.flags).toHaveLength(1);
    expect(a.flags[0]).toMatchObject({ price: 118, band: 'gap', lead: true, held: null });
    const b = merge(a, [quote({ ...four, FanDuel: [119, -140] })], T0 + 60 * MIN).log;
    expect(b.flags).toHaveLength(1);
    expect(b.flags[0]).toMatchObject({ price: 118, held: true, at: a.flags[0].at });
    expect(merge(a, [quote({ ...four, FanDuel: [105, -130] })], T0 + 60 * MIN).log.flags[0].held).toBe(false);
    expect(merge(a, [quote(four)], T0 + 60 * MIN, [game()], { ...seenOf([quote(books)]) }).log.flags[0].held).toBe(false);   // off the board
    expect(merge(a, [quote(four)], T0 + 60 * MIN).log.flags[0].held).toBeNull();   // the book sent nothing at all: no answer
    expect(a.flags[0].held).toBeNull();   // the log before is not written into
    expect(rowOfFlag(b, b.flags[0]).name).toBe('Sidney Crosby');
    expect(booksAtFlag(rowOfFlag(b, b.flags[0]), b.flags[0]).FanDuel).toEqual([118, -140]);
  });
  test('one leader a player, market and band: the best value of the first pull that has any', () => {
    const { log } = merge(null, [quote({ ...books, 'Hard Rock': [115, -140] }), quote({ ...four, FanDuel: [120, -150] }, { line: 3.5, mains: 0 })], T0);
    expect(log.flags.filter((f) => f.lead).map((f) => [f.line, f.price])).toEqual([[3.5, 120]]);
    expect(log.flags.filter((f) => !f.lead)).toHaveLength(2);
    const later = merge(log, [quote({ ...four, BetMGM: [119, -145], FanDuel: [120, -150] })], T0 + 60 * MIN).log;
    expect(later.flags.filter((f) => f.lead)).toHaveLength(1);
  });
  test('a started game is never changed; its flags are not asked again', () => {
    const a = merge(null, [quote(books)], T0).log;
    const at = Date.parse(START) + 5 * MIN;
    const b = merge(a, [quote({ ...four, FanDuel: [900, -140] })], at);
    expect(b.frozen).toBe(1);
    expect([b.log.rows, b.log.flags, b.log.games]).toEqual([a.rows, a.flags, a.games]);
    // Under way in the feed before its listed time: closed too.
    expect(merge(a, [quote(four)], T0 + 60 * MIN, [game({ state: 'LIVE' })]).log.rows).toEqual(a.rows);
  });
  test('a delayed start stays open to its new time; a postponed game is closed', () => {
    const a = merge(null, [quote(books)], T0).log;
    const at = Date.parse(START) + 5 * MIN; const later = '2026-12-27T01:00:00Z';
    const b = merge(a, [quote(four)], at, [game({ startTimeUTC: later })]).log;
    expect(b.games[1].start).toBe(later);
    expect(rowOfFlag(b, b.flags[0]).last.at).toBe(new Date(at).toISOString());
    expect(isOpen(game({ scheduleState: 'PPD' }), T0)).toBe(false);
    expect(merge(a, [quote(four)], T0 + 60 * MIN, [game({ scheduleState: 'PPD' })]).log.rows).toEqual(a.rows);
  });
  test('the pattern is saved once: a refit changes nothing already read', () => {
    expect([2.5, 3.5, 4.5, 5.5, 1.5].map((l) => patternMarkOf('sog', l))).toEqual(['s3', 's4', 's5', 's6', null]);
    const { log } = merge(null, [quote(books)], T0);
    const row = Object.values(log.rows)[0];
    const pat = patternRead(row, { pills: { s3: { p: 0.41, selected: false, rule: 'r1' } }, builtThrough: '2026-12-20', board: 0.44 });
    expect(pat).toMatchObject({ mark: 's3', p: 0.41, rule: 'r1', builtThrough: '2026-12-20', board: 0.44, n: 5, fair: fairOf(books).p });
    const saved = { ...row, pat };
    expect(patternRead(saved, { pills: { s3: { p: 0.9, selected: true, rule: 'r2' } }, builtThrough: '2026-12-27' })).toBe(pat);
    const next = merge({ ...log, rows: { [`87|sog|2.5`]: saved } }, [quote(four)], T0 + 60 * MIN);
    expect(next.opened).toEqual([]);
    expect(Object.values(next.log.rows)[0].pat).toBe(pat);
    // A goal without a two-sided fair chance, and saves, keep none.
    expect(patternRead({ ...row, market: 'goal', first: { at: 'x', books: { FanDuel: [300, null] } } }, {})).toBeNull();
    expect(patternRead({ ...row, market: 'saves' }, {})).toBeNull();
  });
});

describe('when to pull', () => {
  const at = (min) => Date.parse(START) - min * MIN;
  const tried = (min) => ({ lastTry: new Date(at(min)).toISOString() });
  test('no game, or every game started: nothing', () => {
    expect(pullDecision({ schedule: [], now: T0 }).pull).toBe(false);
    expect(pullDecision({ schedule: [game()], now: at(-1) }).pull).toBe(false);
    expect(pullDecision({ schedule: [game({ scheduleState: 'PPD' })], now: T0 }).pull).toBe(false);
  });
  test('far out: once an hour at most; inside 90 minutes: every look, two callers at once being one', () => {
    expect(pullDecision({ schedule: [game()], now: at(300) }).pull).toBe(true);
    expect(pullDecision({ schedule: [game()], health: tried(330), now: at(300) }).pull).toBe(false);
    expect(pullDecision({ schedule: [game()], health: tried(361), now: at(300) }).pull).toBe(true);
    expect(pullDecision({ schedule: [game()], health: tried(90), now: at(80) }).pull).toBe(true);
    expect(pullDecision({ schedule: [game()], health: tried(81), now: at(80) }).pull).toBe(false);
  });
  test('a failure rests 30 minutes, close to a start too', () => {
    const health = failedHealth(null, { now: at(80), error: 'PropFinder 429 for /NHL/odds', status: 429 });
    expect(health).toMatchObject({ error: 'PropFinder 429 for /NHL/odds', errorStatus: 429 });
    expect(pullDecision({ schedule: [game()], health, now: at(51) }).pull).toBe(false);
    expect(pullDecision({ schedule: [game()], health, now: at(49) }).pull).toBe(true);
  });
});
