import { describe, expect, test } from '@jest/globals';
import { buildParlays, parlayRules, poolOf, parlayKey, sharedPlayers, expectedHits, parlayHit, legHit, parlayText, placedOf, legOf, PARLAY_CAP } from '../lib/nhl-data/parlays-pure';

// A slate of four games, two skaters a side, a shots leg each and goals legs for a few.
const GAMES = ['g1', 'g2', 'g3', 'g4'];
const LEGS = [];
let id = 1;
for (const [gi, game] of GAMES.entries()) {
  for (let k = 0; k < 4; k++) {
    const player = id++;
    const p = Math.round((0.75 - gi * 0.04 - k * 0.05) * 1000) / 1000;
    LEGS.push({ player, name: `P${player}`, team: `T${gi}${k < 2 ? 'a' : 'b'}`, game, market: 'sog', height: 3, p });
    if (k === 0) LEGS.push({ player, name: `P${player}`, team: `T${gi}a`, game, market: 'g', height: 1, p: 0.4 - gi * 0.02 });
  }
}

const players = (p) => p.legs.map((l) => l.player);
const gamesOf = (p) => p.legs.map((l) => l.game);

function combos(xs, k, start = 0, acc = [], out = []) {
  if (acc.length === k) { out.push(acc.slice()); return out; }
  for (let i = start; i < xs.length; i++) { acc.push(xs[i]); combos(xs, k, i + 1, acc, out); acc.pop(); }
  return out;
}

describe('the rules', () => {
  test('come out whole and in range', () => {
    expect(parlayRules({})).toEqual({ count: 5, size: 3, maxShared: 1, maxUses: 2, maxPerGame: 1 });
    expect(parlayRules({ count: 500, size: 9, maxShared: 9, maxUses: 0, maxPerGame: 0 })).toEqual({ count: PARLAY_CAP, size: 6, maxShared: 5, maxUses: 1, maxPerGame: 1 });
    expect(parlayRules({ size: 2, maxShared: 4 }).maxShared).toBe(1);   // never the size: that is the same parlay
    expect(parlayRules({ count: 'x' }).count).toBe(5);
  });
});

describe('the pool', () => {
  test('drops legs without a chance and repeats, the likeliest first', () => {
    const pool = poolOf([...LEGS, { ...LEGS[0] }, { player: 99, name: 'Z', game: 'g9', market: 'sog', height: 3, p: 0 }]);
    expect(pool).toHaveLength(LEGS.length);
    for (let i = 1; i < pool.length; i++) expect(pool[i - 1].p).toBeGreaterThanOrEqual(pool[i].p);
  });
  test('a leg off a shuffle survivor', () => {
    const leg = legOf({ row: { id: 7, name: 'A', team: 'TOR', opp: 'MTL', venue: 'H', pos: 'C', line: 'C1', game: 55, start: 'x' }, read: { height: 3, p: 0.6, fair: '-150' } }, 'sog');
    expect(leg).toMatchObject({ player: 7, game: 55, market: 'sog', height: 3, p: 0.6, fair: '-150' });
  });
});

describe('the parlays', () => {
  test('keep every rule: one leg a skater, legs per game, shared skaters, uses', () => {
    const rules = { count: 50, size: 3, maxShared: 1, maxUses: 2, maxPerGame: 1 };
    const { built } = buildParlays(LEGS, rules);
    expect(built.length).toBeGreaterThan(3);
    const uses = new Map();
    for (const p of built) {
      expect(new Set(players(p)).size).toBe(3);
      expect(new Set(gamesOf(p)).size).toBe(3);
      for (const x of players(p)) uses.set(x, (uses.get(x) || 0) + 1);
    }
    for (const n of uses.values()) expect(n).toBeLessThanOrEqual(2);
    for (let i = 0; i < built.length; i++) for (let j = i + 1; j < built.length; j++) {
      expect(sharedPlayers(built[i], built[j])).toBeLessThanOrEqual(1);
      expect(built[i].key).not.toBe(built[j].key);
    }
  });

  test('never the same parlay twice, even with the overlap at its loosest', () => {
    const { built } = buildParlays(LEGS, { count: 50, size: 2, maxShared: 1, maxUses: 50, maxPerGame: 2 });
    expect(new Set(built.map((p) => p.key)).size).toBe(built.length);
    expect(new Set(built.map((p) => players(p).slice().sort().join())).size).toBe(built.length);
  });

  test('the first is the likeliest parlay the rules allow (brute force)', () => {
    const rules = parlayRules({ size: 3, maxPerGame: 1 });
    const { built } = buildParlays(LEGS, { ...rules, count: 1 });
    let best = 0;
    for (const c of combos(LEGS, 3)) {
      if (new Set(c.map((l) => l.player)).size < 3 || new Set(c.map((l) => l.game)).size < 3) continue;
      best = Math.max(best, c.reduce((a, l) => a * l.p, 1));
    }
    expect(built[0].p).toBeCloseTo(best, 3);
  });

  test('the count is a prefix of the room: five are the first five of ten', () => {
    const five = buildParlays(LEGS, { count: 5 });
    const ten = buildParlays(LEGS, { count: 10 });
    expect(five.built.map((p) => p.key)).toEqual(ten.built.slice(0, 5).map((p) => p.key));
    expect(five.room).toBe(ten.room);
    expect(five.built.length).toBe(Math.min(5, five.room));
  });

  test('tighter rules leave less room', () => {
    const loose = buildParlays(LEGS, { count: 50, maxUses: 3, maxShared: 2 }).room;
    const tight = buildParlays(LEGS, { count: 50, maxUses: 1, maxShared: 0 }).room;
    expect(tight).toBeLessThan(loose);
    expect(tight).toBe(Math.floor(16 / 3));   // sixteen skaters, each once, three a parlay
  });

  test('a pool smaller than a parlay builds nothing', () => {
    const r = buildParlays(LEGS.slice(0, 2), { size: 3 });
    expect(r.built).toEqual([]);
    expect(r.room).toBe(0);
  });
});

describe('placed parlays', () => {
  test('count toward the total, the uses and the overlap, and are never built again', () => {
    const first = buildParlays(LEGS, { count: 3 });
    const placed = [placedOf(first.built[0], '2026-12-01T20:00:00Z')];
    const next = buildParlays(LEGS, { count: 3 }, placed);
    expect(next.placed).toHaveLength(1);
    expect(next.placed[0].key).toBe(first.built[0].key);
    expect(next.built).toHaveLength(2);
    for (const p of next.built) {
      expect(p.key).not.toBe(placed[0].key);
      expect(sharedPlayers(p, next.placed[0])).toBeLessThanOrEqual(1);
    }
    expect(next.built.map((p) => p.key)).toEqual(first.built.slice(1, 3).map((p) => p.key));
    const uses = Object.fromEntries(next.uses.map((u) => [u.player, u.n]));
    for (const n of Object.values(uses)) expect(n).toBeLessThanOrEqual(2);
  });

  test('a placed parlay whose legs left the pool still holds its skaters', () => {
    const placed = [{ legs: [{ player: 1, name: 'P1', game: 'g1', market: 'sog', height: 5, p: 0.2 }, { player: 5, name: 'P5', game: 'g2', market: 'sog', height: 5, p: 0.2 }] }];
    const r = buildParlays(LEGS, { count: 10, size: 2, maxUses: 1, maxShared: 0 }, placed);
    for (const p of r.built) { expect(players(p)).not.toContain(1); expect(players(p)).not.toContain(5); }
  });

  test('more placed than the count builds nothing new', () => {
    const first = buildParlays(LEGS, { count: 4 });
    const r = buildParlays(LEGS, { count: 2 }, first.built.map((p) => placedOf(p)));
    expect(r.placed).toHaveLength(4);
    expect(r.built).toEqual([]);
  });
});

describe('reading and grading', () => {
  const p = { key: 'k', legs: [{ player: 1, name: 'A', market: 'sog', height: 3, p: 0.6 }, { player: 2, name: 'B', market: 'g', height: 1, p: 0.4 }], p: 0.24 };
  test('the ticket as text and the parlay key in any order', () => {
    expect(parlayText(p)).toBe('A 3+ SOG · B 1+ G');
    expect(parlayKey(p.legs)).toBe(parlayKey(p.legs.slice().reverse()));
  });
  test('expected winners are the sum of the joint chances', () => {
    expect(expectedHits([p, { p: 0.1 }])).toBeCloseTo(0.34, 3);
  });
  test('graded leg by leg: a miss ends it, an open leg holds it open', () => {
    const box = { 1: { sog: 4, g: 0 }, 2: { sog: 1, g: 1 } };
    expect(parlayHit(p, (id) => box[id])).toBe(true);
    expect(parlayHit(p, (id) => ({ ...box, 2: { sog: 2, g: 0 } })[id])).toBe(false);
    expect(parlayHit(p, (id) => (id === 1 ? box[1] : undefined))).toBe(null);
    expect(parlayHit(p, (id) => (id === 1 ? { sog: 1 } : undefined))).toBe(false);
    expect(legHit(p.legs[1], () => null)).toBe(null);   // did not dress
  });
});
