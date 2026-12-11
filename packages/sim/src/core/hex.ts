// Odd-r offset hex grid (odd rows shoved right). Integers only.
import { BATTLE_COLS, BATTLE_ROWS, BOARD_ROWS } from '../rules';

export type Hex = { row: number; col: number };

export const ROWS = BATTLE_ROWS;
export const COLS = BATTLE_COLS;
/** Rows of one side's half of the battle grid: the board's rows. */
export const SIDE_ROWS = BOARD_ROWS;

// Order: E, W, NE, NW, SE, SW. Each entry is [dRow, dCol].
const EVEN: ReadonlyArray<readonly [number, number]> = [[0, 1], [0, -1], [-1, 0], [-1, -1], [1, 0], [1, -1]];
const ODD: ReadonlyArray<readonly [number, number]> = [[0, 1], [0, -1], [-1, 1], [-1, 0], [1, 1], [1, 0]];

export function inBounds(h: Hex): boolean {
  return h.row >= 0 && h.row < ROWS && h.col >= 0 && h.col < COLS;
}

export function hexKey(h: Hex): number {
  return h.row * COLS + h.col;
}

function offsetsFor(row: number): ReadonlyArray<readonly [number, number]> {
  return (row & 1) === 1 ? ODD : EVEN;
}

function stepIn(h: Hex, dir: number): Hex {
  const [dr, dc] = offsetsFor(h.row)[dir] as readonly [number, number];
  return { row: h.row + dr, col: h.col + dc };
}

export function neighbors(h: Hex): Hex[] {
  const out: Hex[] = [];
  for (let dir = 0; dir < 6; dir++) {
    const n = stepIn(h, dir);
    if (inBounds(n)) out.push(n);
  }
  return out;
}

export function distance(a: Hex, b: Hex): number {
  const aq = a.col - ((a.row - (a.row & 1)) >> 1);
  const bq = b.col - ((b.row - (b.row & 1)) >> 1);
  const dq = aq - bq;
  const dr = a.row - b.row;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) >> 1;
}

export function toBattle(side: 0 | 1, local: Hex): Hex {
  return side === 0
    ? { row: SIDE_ROWS + local.row, col: local.col }
    : { row: SIDE_ROWS - 1 - local.row, col: COLS - 1 - local.col };
}

export function toLocal(side: 0 | 1, battle: Hex): Hex {
  return side === 0
    ? { row: battle.row - SIDE_ROWS, col: battle.col }
    : { row: SIDE_ROWS - 1 - battle.row, col: COLS - 1 - battle.col };
}

/**
 * The battle board as `side` sees it: unchanged for side 0, rotated 180 degrees for side 1. Searches and
 * tie-breaks that run in this frame give mirrored results on mirrored boards (R13). The rotation keeps
 * adjacency and distance, and is its own inverse, so `sideView(side, ·)` also maps a result back.
 * For side 0 it returns `h` itself (no allocation on the movement hot path): copy before storing it.
 */
export function sideView(side: 0 | 1, h: Hex): Hex {
  return side === 0 ? h : { row: ROWS - 1 - h.row, col: COLS - 1 - h.col };
}

function stepDirToward(from: Hex, to: Hex): number {
  if (from.row === to.row && from.col === to.col) return -1;
  let best = -1;
  let bestDist = Infinity;
  for (let dir = 0; dir < 6; dir++) {
    const n = stepIn(from, dir);
    if (!inBounds(n)) continue;
    const d = distance(n, to);
    if (d < bestDist) {
      bestDist = d;
      best = dir;
    }
  }
  return best;
}

export function stepToward(from: Hex, to: Hex): Hex | null {
  const dir = stepDirToward(from, to);
  return dir < 0 ? null : stepIn(from, dir);
}

/**
 * The hex one step past `toward`, in the direction `line(from, toward, ·)` takes from `from`.
 * Null when `from` equals `toward` or that hex is off the board.
 */
export function stepBeyond(from: Hex, toward: Hex): Hex | null {
  const dir = stepDirToward(from, toward);
  if (dir < 0) return null;
  const beyond = stepIn(toward, dir);
  return inBounds(beyond) ? beyond : null;
}

export function line(from: Hex, toward: Hex, length: number): Hex[] {
  const dir = stepDirToward(from, toward);
  if (dir < 0) return [];
  const out: Hex[] = [];
  let cur = from;
  for (let i = 0; i < length; i++) {
    cur = stepIn(cur, dir);
    if (!inBounds(cur)) break;
    out.push(cur);
  }
  return out;
}
