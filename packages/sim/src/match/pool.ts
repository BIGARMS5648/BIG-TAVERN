// The shared pool of guest copies.
//
// Fixed order: the pool is keyed, and every draw walks the guests, in `db.guestsByCost` order:
// cost 1..5, ids ascending within a cost (buildContentDb sorts them). Summons and creeps never
// enter the pool.
import type { Star } from '../battle/types';
import type { ContentDb } from '../content/types';
import type { Rng } from '../core/rng';
import { POOL_COPIES } from '../rules';
import type { Loc, MatchState, PlayerState, UnitInstance } from './types';

/** Base copies held by a unit of this star: 1, 3 or 9. */
export function starCopies(star: Star): number {
  return star === 1 ? 1 : star === 2 ? 3 : 9;
}

/** The cost of a guest; throws for an id that is not a guest. */
export function guestCost(db: ContentDb, unitId: string): number {
  const def = Object.hasOwn(db.units, unitId) ? db.units[unitId] : undefined;
  if (def === undefined || def.kind !== 'guest') throw new Error(`${unitId} is not a guest`);
  return def.cost;
}

/** Every guest at its full POOL_COPIES count. */
export function createPool(db: ContentDb): Record<string, number> {
  const pool: Record<string, number> = {};
  db.guestsByCost.forEach((ids, i) => {
    const copies = POOL_COPIES[i];
    if (copies === undefined) throw new Error(`no POOL_COPIES for cost ${i + 1}`);
    for (const id of ids) pool[id] = copies;
  });
  return pool;
}

/** Copies left in the pool across these ids. */
export function copiesLeft(s: MatchState, ids: readonly string[]): number {
  let n = 0;
  for (const id of ids) n += s.pool[id] ?? 0;
  return n;
}

/**
 * Draws one guest from `ids` (skipping `exclude`), weighted by remaining copies, and takes that
 * copy out of the pool. Null, with no draw, when none has copies left.
 */
export function drawGuest(s: MatchState, rng: Rng, ids: readonly string[], exclude: readonly string[] = []): string | null {
  const candidates = ids.filter((id) => !exclude.includes(id));
  const total = copiesLeft(s, candidates);
  if (total === 0) return null;
  let r = rng.int(total);
  for (const id of candidates) {
    const n = s.pool[id] ?? 0;
    if (r < n) {
      s.pool[id] = n - 1;
      return id;
    }
    r -= n;
  }
  throw new Error('drawGuest: weighted pick out of range');
}

/** Puts copies back into the pool (a shop or opening offer is 1; a unit is starCopies). */
export function returnCopies(s: MatchState, unitId: string, copies: number): void {
  s.pool[unitId] = (s.pool[unitId] ?? 0) + copies;
}

/** Every unit the player owns with where it sits: the board in row-major order, then the bench by slot. */
export function ownedUnitsAt(p: PlayerState): { u: UnitInstance; loc: Loc }[] {
  const out: { u: UnitInstance; loc: Loc }[] = [];
  p.board.forEach((row, r) =>
    row.forEach((u, c) => {
      if (u !== null) out.push({ u, loc: { zone: 'board', row: r, col: c } });
    }),
  );
  p.bench.forEach((u, slot) => {
    if (u !== null) out.push({ u, loc: { zone: 'bench', slot } });
  });
  return out;
}

/** Every unit the player owns: the board in row-major order, then the bench by slot. */
export function ownedUnits(p: PlayerState): UnitInstance[] {
  return ownedUnitsAt(p).map(({ u }) => u);
}

/**
 * Returns everything the player holds out of the pool (owned units, shop offers, the opening offer)
 * and clears it: board, bench and shop slots become null, the opening null. Items on the units go with them.
 */
export function releaseToPool(s: MatchState, p: PlayerState): void {
  for (const u of ownedUnits(p)) returnCopies(s, u.unitId, starCopies(u.star));
  for (const id of p.shop) if (id !== null) returnCopies(s, id, 1);
  for (const id of p.opening ?? []) returnCopies(s, id, 1);
  for (const row of p.board) row.fill(null);
  p.bench.fill(null);
  p.shop.fill(null);
  p.opening = null;
}

/**
 * True when, for every guest, pool + shop offers + opening offers + owned copies (1-star 1,
 * 2-star 3, 3-star 9) = POOL_COPIES of its cost, with no negative or unknown pool entry.
 */
export function poolInvariant(s: MatchState, db: ContentDb): boolean {
  const counts = new Map<string, number>();
  const add = (id: string, n: number): void => {
    counts.set(id, (counts.get(id) ?? 0) + n);
  };
  for (const [id, n] of Object.entries(s.pool)) {
    if (!Number.isInteger(n) || n < 0) return false;
    add(id, n);
  }
  for (const p of s.players) {
    for (const id of p.shop) if (id !== null) add(id, 1);
    for (const id of p.opening ?? []) add(id, 1);
    for (const u of ownedUnits(p)) add(u.unitId, starCopies(u.star));
  }
  let guests = 0;
  for (const [i, ids] of db.guestsByCost.entries()) {
    for (const id of ids) {
      guests += 1;
      if (counts.get(id) !== POOL_COPIES[i]) return false;
    }
  }
  return counts.size === guests;
}
