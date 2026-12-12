import { describe, it, expect } from 'vitest';
import { nextU32, randInt, shuffle } from '../src/rng';

const seq = (seed: number, n: number) => {
  const out: number[] = []; let s = seed;
  for (let i = 0; i < n; i++) { const [v, ns] = nextU32(s); out.push(v); s = ns; }
  return out;
};
describe('rng', () => {
  it('is deterministic per seed', () => {
    expect(seq(42, 5)).toEqual(seq(42, 5));
    expect(seq(43, 5)).not.toEqual(seq(42, 5));
  });
  it('randInt covers 0..n-1 only', () => {
    const seen = new Set<number>(); let s = 7;
    for (let i = 0; i < 10_000; i++) { const [v, ns] = randInt(s, 6); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(6); seen.add(v); s = ns; }
    expect(seen.size).toBe(6);
  });
  it('shuffle returns a deterministic permutation and leaves the input alone', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const [a] = shuffle(input, 99); const [b] = shuffle(input, 99);
    expect(a).toEqual(b); expect([...a].sort((x, y) => x - y)).toEqual(input); expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
