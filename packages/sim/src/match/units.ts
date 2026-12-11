// Unit placement, acquisition and star-ups.
import type { ContentDb } from '../content/types';
import { BENCH_SLOTS, BOARD_COLS, BOARD_ROWS } from '../rules';
import { addItem } from './items';
import { ownedUnits, starCopies } from './pool';
import type { Loc, MatchState, PlayerState, UnitInstance } from './types';

function inRange(n: unknown, size: number): boolean {
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) < size;
}

/** A well-formed board hex or bench slot (guards intents from outside). */
export function isValidLoc(loc: Loc): boolean {
  if (typeof loc !== 'object' || loc === null) return false;
  if (loc.zone === 'board') return inRange(loc.row, BOARD_ROWS) && inRange(loc.col, BOARD_COLS);
  if (loc.zone === 'bench') return inRange(loc.slot, BENCH_SLOTS);
  return false;
}

export function sameLoc(a: Loc, b: Loc): boolean {
  if (a.zone === 'board') return b.zone === 'board' && a.row === b.row && a.col === b.col;
  return b.zone === 'bench' && a.slot === b.slot;
}

/** The unit at a valid location, or null. */
export function unitAt(p: PlayerState, loc: Loc): UnitInstance | null {
  return (loc.zone === 'board' ? p.board[loc.row]?.[loc.col] : p.bench[loc.slot]) ?? null;
}

export function setAt(p: PlayerState, loc: Loc, u: UnitInstance | null): void {
  if (loc.zone === 'bench') {
    p.bench[loc.slot] = u;
    return;
  }
  const row = p.board[loc.row];
  if (row === undefined) throw new Error(`no board row ${loc.row}`);
  row[loc.col] = u;
}

export function countBoard(p: PlayerState): number {
  let n = 0;
  for (const row of p.board) for (const u of row) if (u !== null) n += 1;
  return n;
}

/** Base copies of a guest owned on board and bench (1-star 1, 2-star 3, 3-star 9). */
export function copiesOwned(p: PlayerState, unitId: string): number {
  let n = 0;
  for (const u of ownedUnits(p)) if (u.unitId === unitId) n += starCopies(u.star);
  return n;
}

/** Auto-fill column order within a row: the centre first, then outward. */
const FILL_COLS: readonly number[] = [3, 2, 4, 1, 5, 0, 6];

/**
 * Before a battle: while the board holds fewer units than the level and the bench has units, the first
 * bench unit (lowest slot) takes the first empty board hex, rows front to back (row 0 first), columns in
 * FILL_COLS order.
 */
export function autoFill(p: PlayerState): void {
  while (countBoard(p) < p.level) {
    const slot = p.bench.findIndex((u) => u !== null);
    if (slot < 0) return;
    const hex = firstEmptyFillHex(p);
    if (hex === null) return;
    setAt(p, hex, p.bench[slot] ?? null);
    p.bench[slot] = null;
  }
}

function firstEmptyFillHex(p: PlayerState): Loc | null {
  for (let row = 0; row < BOARD_ROWS; row++) {
    for (const col of FILL_COLS) if (p.board[row]?.[col] === null) return { zone: 'board', row, col };
  }
  return null;
}

/** The first empty bench slot, or -1 when the bench is full. */
export function firstEmptyBench(p: PlayerState): number {
  return p.bench.findIndex((u) => u === null);
}

/** Locations of (unitId, star) copies: board in row-major order, then bench by slot. */
function locsOf(p: PlayerState, unitId: string, star: number): Loc[] {
  const locs: Loc[] = [];
  p.board.forEach((row, r) =>
    row.forEach((u, c) => {
      if (u !== null && u.unitId === unitId && u.star === star) locs.push({ zone: 'board', row: r, col: c });
    }),
  );
  p.bench.forEach((u, slot) => {
    if (u !== null && u.unitId === unitId && u.star === star) locs.push({ zone: 'bench', slot });
  });
  return locs;
}

/** A new 1-star copy fits: the bench has room, or two owned 1-stars make it complete a combine. */
export function canAcquire(p: PlayerState, unitId: string): boolean {
  return firstEmptyBench(p) >= 0 || locsOf(p, unitId, 1).length >= 2;
}

/**
 * Merges three (unitId, star) copies, then checks the next star. `incoming` is a just-acquired copy
 * that holds no slot (full bench). The result keeps the iid and location of the first board copy in
 * row-major order, else of the lowest bench slot among the merged copies. Items of the three copies
 * are added to the merged unit in ascending iid order through addItem (so loose components combine);
 * whatever it refuses goes to `p.items`.
 */
export function combineUnits(p: PlayerState, unitId: string, db: ContentDb, incoming: UnitInstance | null = null): void {
  let floating = incoming;
  for (const star of [1, 2] as const) {
    const withFloating = floating !== null && floating.star === star;
    const needed = withFloating ? 2 : 3;
    const locs = locsOf(p, unitId, star).slice(0, needed);
    if (locs.length < needed) break;
    const parts = locs.map((l) => unitAt(p, l) as UnitInstance);
    if (withFloating && floating !== null) parts.push(floating);
    const keeper = parts[0] as UnitInstance;
    const merged: UnitInstance = { iid: keeper.iid, unitId, star: star === 1 ? 2 : 3, items: [] };
    for (const id of [...parts].sort((x, y) => x.iid - y.iid).flatMap((u) => u.items)) {
      if (addItem(merged, id, db) !== null) p.items.push(id);
    }
    for (const l of locs) setAt(p, l, null);
    setAt(p, locs[0] as Loc, merged);
    if (withFloating) floating = null;
  }
  if (floating !== null) throw new Error(`combineUnits: no room for ${unitId}`);
}

/**
 * Gives the seat a new 1-star copy (the caller has taken it out of the shop or offer): it takes the
 * first empty bench slot, then merges. With a full bench it must complete a combine (see canAcquire).
 */
export function acquireUnit(s: MatchState, p: PlayerState, unitId: string, db: ContentDb): void {
  if (!canAcquire(p, unitId)) throw new Error(`acquireUnit: no room for ${unitId}`);
  const u: UnitInstance = { iid: s.nextIid, unitId, star: 1, items: [] };
  s.nextIid += 1;
  const slot = firstEmptyBench(p);
  if (slot >= 0) {
    p.bench[slot] = u;
    combineUnits(p, unitId, db);
  } else {
    combineUnits(p, unitId, db, u);
  }
}
