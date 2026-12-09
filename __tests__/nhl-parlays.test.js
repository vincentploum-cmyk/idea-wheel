import { describe, expect, test } from '@jest/globals';
import { buildParlays, parlayRules, poolOf, parlayKey, sharedPlayers, expectedHits, parlayHit, legHit, parlayText, placedOf, legOf, PARLAY_CAP, LEG_TYPES, legTypesOf, legRead, legsFor, legLabel } from '../lib/nhl-data/parlays-pure';
import { pointsOf, withActuals, poissonAtLeast, shotsAtLeast } from '../lib/nhl-data/picks-pure';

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

describe('the leg menu (4+ / 5+ SOG, 2+ G, 1+ / 2+ points)', () => {
  const rows = [
    { id: 1, name: 'A', team: 'TOR', opp: 'MTL', game: 10, lamS: 4.2, lamG: 0.6, points: { lam: 1.2, p1: 0.66, p2: 0.31 } },
    { id: 2, name: 'B', team: 'MTL', opp: 'TOR', game: 10, lamS: 2.1, lamG: 0.2, points: { lam: 0.5, p1: 0.38, p2: 0.09 } },
    { id: 3, name: 'C', team: 'BOS', opp: 'NYR', game: 11, lamS: 3.3, lamG: 0.45, points: null },
  ];
  test('the defaults are the board’s two marks; a stored choice wins, a bad floor falls back', () => {
    const types = legTypesOf();
    expect(types.filter((t) => t.on).map((t) => t.key)).toEqual(['sog3', 'g1']);
    expect(types.map((t) => legLabel(t))).toEqual(['3+ SOG', '4+ SOG', '5+ SOG', '1+ G', '2+ G', '1+ PTS', '2+ PTS']);
    const mine = legTypesOf({ sog4: { on: true, floor: 0.4 }, g1: { on: false }, pts1: { on: true, floor: 7 } });
    expect(mine.find((t) => t.key === 'sog4')).toMatchObject({ on: true, floor: 0.4 });
    expect(mine.find((t) => t.key === 'g1').on).toBe(false);
    expect(mine.find((t) => t.key === 'pts1')).toMatchObject({ on: true, floor: 0.5 });
  });
  test('a leg type reads its height; points read the run’s figures', () => {
    const t = (key) => LEG_TYPES.find((x) => x.key === key);
    expect(legRead(rows[0], t('sog5')).p).toBeCloseTo(shotsAtLeast(4.2, 5), 3);
    expect(legRead(rows[0], t('g2')).p).toBeCloseTo(poissonAtLeast(0.6, 2), 3);
    expect(legRead(rows[0], t('pts1'))).toMatchObject({ height: 1, p: 0.66 });
    expect(legRead(rows[0], t('pts2')).p).toBe(0.31);
    expect(legRead(rows[2], t('pts1'))).toBeNull();   // no run, no points leg
  });
  test('the pool holds each switched-on type’s skaters over its floor, and counts the rest', () => {
    const types = legTypesOf({ sog3: { on: false }, g1: { on: false }, sog4: { on: true, floor: 0.45 }, pts1: { on: true, floor: 0.5 }, pts2: { on: true, floor: 0.3 } });
    const { legs, counts } = legsFor(rows, types);
    expect(legs.map((l) => `${l.player}:${l.market}${l.height}`).sort()).toEqual(['1:pts1', '1:pts2', '1:sog4']);
    expect(counts.sog3).toBeGreaterThanOrEqual(2);   // counted though off
    expect(counts.pts1).toBe(1);
    // One leg a skater: his 4+ SOG, 1+ and 2+ points never share a parlay.
    const out = buildParlays([...legs, ...legsFor(rows, legTypesOf({ sog3: { on: true, floor: 0.3 }, g1: { on: false } })).legs.filter((l) => l.player !== 1)], { size: 2, count: 10, maxUses: 5, maxPerGame: 2 });
    for (const p of out.built) expect(new Set(p.legs.map((l) => l.player)).size).toBe(2);
    expect(parlayText({ legs: [legs.find((l) => l.market === 'pts')] })).toMatch(/1\+ PTS|2\+ PTS/);
  });
  test('a points leg grades on goals + assists, and stays open without the assists', () => {
    const leg = { player: 1, market: 'pts', height: 2 };
    expect(legHit(leg, () => ({ sog: 3, g: 1, pts: 2 }))).toBe(true);
    expect(legHit(leg, () => ({ sog: 3, g: 1, pts: 1 }))).toBe(false);
    expect(legHit(leg, () => ({ sog: 3, g: 1 }))).toBe(null);
  });
});

describe('the run’s points read', () => {
  test('its 1+ / 2+ figures, a missing one read off λ points, 2+ never over 1+', () => {
    expect(pointsOf({ pts: 1.1, p1p: 0.62, p2p: 0.28 })).toEqual({ lam: 1.1, p1: 0.62, p2: 0.28 });
    expect(pointsOf({ pts: 1.1 }).p1).toBeCloseTo(poissonAtLeast(1.1, 1), 3);
    expect(pointsOf({ p1p: 0.2, p2p: 0.5 })).toEqual({ lam: null, p1: 0.2, p2: 0.2 });
    expect(pointsOf({ sog: 3 })).toBeNull();
    expect(pointsOf(null)).toBeNull();
  });
  test('the box score puts points on the row when it has the assists', () => {
    const [a, b] = withActuals([{ id: 1 }, { id: 2 }], [{ id: 1, sog: 3, g: 1, a: 2 }, { id: 2, sog: 1, g: 0 }]);
    expect(a.actual).toEqual({ sog: 3, g: 1, pts: 3 });
    expect(b.actual).toEqual({ sog: 1, g: 0 });
  });
});
