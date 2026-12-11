import { COLS, ROWS, distance, hexKey, inBounds, neighbors, sideView, type Hex } from '../core/hex';
import { clamp } from '../core/math';
import type { BattleCtx, BattleUnit, Side } from './types';

const CELLS = ROWS * COLS;

function hexOf(key: number): Hex {
  return { row: Math.floor(key / COLS), col: key % COLS };
}

/** Occupancy by hexKey. A living unit occupies its hex, also at hp <= 0 until the death phase. */
export function occupiedCells(units: readonly BattleUnit[]): boolean[] {
  const occ = new Array<boolean>(CELLS).fill(false);
  for (const u of units) if (u.alive) occ[hexKey(u.hex)] = true;
  return occ;
}

/**
 * BFS from `origin` over all hexes in neighbour order (E, W, NE, NW, SE, SW), returning the first
 * free hex: the origin itself when it is free. An out-of-bounds origin is clamped onto the board.
 * For side 1 the search runs in its 180-degree-rotated frame (R13), so mirrored origins on
 * mirrored boards give mirrored hexes.
 */
export function nearestEmptyHex(units: readonly BattleUnit[], origin: Hex, side: Side = 0): Hex | null {
  const occ = occupiedCells(units);
  const clamped = inBounds(origin)
    ? { row: origin.row, col: origin.col }
    : { row: clamp(origin.row, 0, ROWS - 1), col: clamp(origin.col, 0, COLS - 1) };
  const start = sideView(side, clamped);
  const seen = new Array<boolean>(CELLS).fill(false);
  seen[hexKey(start)] = true;
  const queue: Hex[] = [start];
  for (let i = 0; i < queue.length; i++) {
    const h = queue[i] as Hex;
    const onBoard = sideView(side, h);
    if (occ[hexKey(onBoard)] !== true) return onBoard;
    for (const n of neighbors(h)) {
      const k = hexKey(n);
      if (seen[k] === true) continue;
      seen[k] = true;
      queue.push(n);
    }
  }
  return null;
}

/**
 * The first step of a shortest path from the mover's hex to the nearest free hex within `range`
 * of the target, walking only over free hexes. BFS in neighbour order (mirrored for side 1).
 * Null when the mover is already in range or no such path exists.
 */
export function stepTowardRange(
  units: readonly BattleUnit[],
  mover: BattleUnit,
  target: BattleUnit,
  range: number,
): Hex | null {
  const side = mover.side;
  const occ = occupiedCells(units);
  const start = sideView(side, mover.hex);
  const goal = sideView(side, target.hex);
  if (distance(start, goal) <= range) return null;
  const startKey = hexKey(start);
  const parent = new Array<number>(CELLS).fill(-1);
  parent[startKey] = startKey;
  const queue: Hex[] = [start];
  for (let i = 0; i < queue.length; i++) {
    const h = queue[i] as Hex;
    for (const n of neighbors(h)) {
      const k = hexKey(n);
      if (parent[k] !== -1 || occ[hexKey(sideView(side, n))] === true) continue;
      parent[k] = hexKey(h);
      if (distance(n, goal) <= range) {
        let cur = k;
        while (parent[cur] !== startKey) cur = parent[cur] as number;
        return sideView(side, hexOf(cur));
      }
      queue.push(n);
    }
  }
  return null;
}

/**
 * Teleports `u` to the free hex nearest to `destination`, searched in u's side frame (R13) while u still
 * stands on its old hex, then emits `leap`. Occupancy follows the unit's hex, so moving the hex frees the
 * old one and takes the new one. Returns false (and does nothing) when no hex is free.
 */
export function leapTo(ctx: BattleCtx, u: BattleUnit, destination: Hex): boolean {
  const to = ctx.nearestEmptyHex(destination, u.side);
  if (to === null) return false;
  u.hex = { row: to.row, col: to.col };
  ctx.emit({ k: 'leap', id: u.id, to: { row: to.row, col: to.col } });
  return true;
}
