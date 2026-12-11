import { distance } from '../core/hex';
import type { BattleUnit } from './types';

export function inRange(u: BattleUnit, target: BattleUnit): boolean {
  return distance(u.hex, target.hex) <= u.stats.range;
}

/** The living enemy nearest to `u`; ties go to the lowest id. Null if none is left. */
export function nearestEnemy(units: readonly BattleUnit[], u: BattleUnit): BattleUnit | null {
  let best: BattleUnit | null = null;
  let bestDist = 0;
  for (const o of units) {
    if (!o.alive || o.side === u.side) continue;
    const d = distance(u.hex, o.hex);
    if (best === null || d < bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Keeps the current target while it is alive and within range; otherwise retargets to the
 * nearest enemy. Writes `u.targetId` and returns the target (null when no enemy is alive).
 */
export function chooseTarget(units: readonly BattleUnit[], u: BattleUnit): BattleUnit | null {
  const cur = u.targetId === null ? undefined : units[u.targetId];
  if (cur !== undefined && cur.alive && inRange(u, cur)) return cur;
  const next = nearestEnemy(units, u);
  u.targetId = next === null ? null : next.id;
  return next;
}
