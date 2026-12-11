import { describe, expect, it } from 'vitest';
import { BASE_INCOME, SHOP_ODDS_BP, STAGE_DAMAGE, sellValue, streakBonus } from '../src/rules';
import { createRng, deriveSeed, rngFrom } from '../src/core/rng';
import { Fnv32, hashJson } from '../src/core/hash';
import { idiv, mulBp, clamp } from '../src/core/math';

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const xs = [0, 1, 2, 3, 4].map(() => a.next());
    expect([0, 1, 2, 3, 4].map(() => b.next())).toEqual(xs);
  });
  it('int(6) covers all values evenly enough', () => {
    const r = createRng(7);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) counts[r.int(6)]! += 1;
    for (const c of counts) expect(c).toBeGreaterThanOrEqual(800);
  });
  it('chance edges', () => {
    const r = createRng(1);
    for (let i = 0; i < 500; i++) {
      expect(r.chance(0)).toBe(false);
      expect(r.chance(10000)).toBe(true);
    }
  });
  it('deriveSeed is order sensitive', () => {
    expect(deriveSeed(1, 2, 3)).not.toBe(deriveSeed(1, 3, 2));
  });
  it('rngFrom continues the sequence and mutates the state in place', () => {
    const r = createRng(9);
    r.next();
    const copy = JSON.parse(JSON.stringify(r.state));
    const r2 = rngFrom(copy);
    const before = JSON.stringify(copy);
    expect(r2.next()).toBe(r.next());
    expect(JSON.stringify(copy)).not.toBe(before);
    expect(r2.next()).toBe(r.next());
  });
  it('shuffle keeps elements', () => {
    const xs = [1, 2, 3, 4, 5];
    createRng(3).shuffle(xs);
    expect([...xs].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('rules', () => {
  it('sellValue', () => {
    expect(sellValue(1, 2)).toBe(3);
    expect(sellValue(3, 2)).toBe(8);
    expect(sellValue(4, 3)).toBe(35);
    expect(sellValue(2, 1)).toBe(2);
  });
  it('streakBonus', () => {
    expect(streakBonus(-4)).toBe(2);
    expect(streakBonus(1)).toBe(0);
    expect(streakBonus(3)).toBe(1);
    expect(streakBonus(7)).toBe(3);
  });
  it('STAGE_DAMAGE', () => {
    expect(STAGE_DAMAGE(9)).toBe(15);
    expect(STAGE_DAMAGE(2)).toBe(2);
    expect(STAGE_DAMAGE(6)).toBe(12);
  });
  it('BASE_INCOME', () => {
    expect(BASE_INCOME(1, 1)).toBe(0);
    expect(BASE_INCOME(1, 4)).toBe(3);
    expect(BASE_INCOME(3, 2)).toBe(5);
  });
  it('shop odds rows sum to 10000', () => {
    expect(SHOP_ODDS_BP).toHaveLength(10);
    for (const row of SHOP_ODDS_BP) expect(row.reduce((a, b) => a + b, 0)).toBe(10000);
  });
});

describe('math and hash', () => {
  it('integer math', () => {
    expect(idiv(-7, 2)).toBe(-4);
    expect(mulBp(150, 18000)).toBe(270);
    expect(clamp(5, 0, 3)).toBe(3);
  });
  it('the hash rejects anything that is not an integer (M3)', () => {
    for (const bad of [1.5, Number.NaN, Infinity, -Infinity]) {
      expect(() => hashJson(bad)).toThrow(/integer/);
      expect(() => hashJson({ a: [bad] })).toThrow(/integer/);
      expect(() => new Fnv32().add(bad)).toThrow(/integer/);
    }
    expect(() => hashJson({ a: -3, b: 2 ** 40, c: [0] })).not.toThrow();
  });

  it('hashJson is key-order independent and nested', () => {
    expect(hashJson({ b: 1, a: 2 })).toBe(hashJson({ a: 2, b: 1 }));
    expect(hashJson({ x: [{ q: 1, p: 2 }] })).toBe(hashJson({ x: [{ p: 2, q: 1 }] }));
    expect(hashJson({ a: 1 })).not.toBe(hashJson({ a: 2 }));
  });
});
