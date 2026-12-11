import { describe, it, expect } from 'vitest';
import { neighbors, distance, toBattle, toLocal, line, stepToward, inBounds, hexKey, ROWS, COLS, SIDE_ROWS } from '../src/core/hex';
import type { Hex } from '../src/core/hex';

const all: Hex[] = [];
for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) all.push({ row, col });
const local: Hex[] = all.filter((h) => h.row < SIDE_ROWS);

describe('hex', () => {
  it('constants and keys', () => {
    expect([ROWS, COLS, SIDE_ROWS]).toEqual([8, 7, 4]);
    expect(hexKey({ row: 2, col: 3 })).toBe(17);
    expect(inBounds({ row: 8, col: 0 })).toBe(false);
    expect(inBounds({ row: 0, col: -1 })).toBe(false);
  });
  it('corner has 2 neighbours', () => {
    expect(neighbors({ row: 0, col: 0 })).toEqual([{ row: 0, col: 1 }, { row: 1, col: 0 }]);
  });
  it('interior odd row has 6 neighbours incl (r-1,c+1)', () => {
    const n = neighbors({ row: 3, col: 3 });
    expect(n).toHaveLength(6);
    expect(n).toContainEqual({ row: 2, col: 4 });
  });
  it('distance adjacent and symmetric', () => {
    expect(distance({ row: 4, col: 3 }, { row: 3, col: 3 })).toBe(1);
    for (const a of all) for (const b of all) expect(distance(a, b)).toBe(distance(b, a));
  });
  it('neighbours are at distance 1', () => {
    for (const a of all) for (const n of neighbors(a)) expect(distance(a, n)).toBe(1);
  });
  it('side mapping', () => {
    expect(toBattle(1, { row: 0, col: 0 })).toEqual({ row: 3, col: 6 });
    expect(toBattle(0, { row: 0, col: 0 })).toEqual({ row: 4, col: 0 });
    for (const s of [0, 1] as const) for (const h of local) expect(toLocal(s, toBattle(s, h))).toEqual(h);
  });
  it('side 1 mapping preserves distance', () => {
    for (const a of local) for (const b of local)
      expect(distance(toBattle(1, a), toBattle(1, b))).toBe(distance(toBattle(0, a), toBattle(0, b)));
  });
  it('stepToward', () => {
    expect(stepToward({ row: 2, col: 2 }, { row: 2, col: 2 })).toBeNull();
    expect(stepToward({ row: 2, col: 2 }, { row: 2, col: 5 })).toEqual({ row: 2, col: 3 });
  });
  it('line', () => {
    const l = line({ row: 7, col: 3 }, { row: 0, col: 3 }, 3);
    expect(l).toHaveLength(3);
    expect(l.map((h) => distance({ row: 7, col: 3 }, h))).toEqual([1, 2, 3]);
    expect(line({ row: 0, col: 0 }, { row: 0, col: 0 }, 3)).toEqual([]);
    expect(line({ row: 0, col: 5 }, { row: 0, col: 6 }, 5)).toHaveLength(1);
  });
});
