import { distance, sideView, type Hex } from '../core/hex';
import { BP, idiv } from '../core/math';
import type { BattleUnit } from './types';

// Every finder walks `units` in id order and replaces its pick only on a strictly better score, so
// ties always go to the lowest id unless a finder says otherwise. "Alive" is the `alive` flag: a unit
// at hp <= 0 still counts until the death phase, as everywhere else in the engine.

export function inRange(u: BattleUnit, target: BattleUnit): boolean {
  return distance(u.hex, target.hex) <= u.stats.range;
}

function isEnemyOf(u: BattleUnit, o: BattleUnit): boolean {
  return o.alive && o.side !== u.side;
}

/** The unit nearest to `from` among those `pick` accepts; ties go to the lowest id. */
export function nearestUnit(
  units: readonly BattleUnit[],
  from: Hex,
  pick: (o: BattleUnit) => boolean,
): BattleUnit | null {
  let best: BattleUnit | null = null;
  let bestDist = 0;
  for (const o of units) {
    if (!pick(o)) continue;
    const d = distance(from, o.hex);
    if (best === null || d < bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/** The living enemy nearest to `u`; ties go to the lowest id. Null if none is left. */
export function nearestEnemy(units: readonly BattleUnit[], u: BattleUnit): BattleUnit | null {
  return nearestUnit(units, u.hex, (o) => isEnemyOf(u, o));
}

/** The living enemy farthest from `u`; ties go to the lowest id. Null if none is left. */
export function farthestEnemy(units: readonly BattleUnit[], u: BattleUnit): BattleUnit | null {
  let best: BattleUnit | null = null;
  let bestDist = 0;
  for (const o of units) {
    if (!isEnemyOf(u, o)) continue;
    const d = distance(u.hex, o.hex);
    if (best === null || d > bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/**
 * The living ally of `u` (u included, hp > 0: a dying unit is no heal target) with the lowest floor(hp x BP / maxHp); ties go to the lowest id.
 * Null only if `u` itself is not alive and has no living ally.
 */
export function lowestHpAlly(units: readonly BattleUnit[], u: BattleUnit): BattleUnit | null {
  let best: BattleUnit | null = null;
  let bestRatio = 0;
  for (const o of units) {
    if (!o.alive || o.hp <= 0 || o.side !== u.side) continue;
    const ratio = idiv(o.hp * BP, Math.max(1, o.maxHp));
    if (best === null || ratio < bestRatio) {
      best = o;
      bestRatio = ratio;
    }
  }
  return best;
}

/**
 * The living enemy of `u` whose hex has the most living enemies of `u` within 1 hex (itself included).
 * Ties go to the lowest row, then the lowest col, read in u's side frame (`sideView`), so mirrored boards
 * pick mirrored units; for side 0 that is the battle (row, col). Null if no enemy is left.
 */
export function densestEnemy(units: readonly BattleUnit[], u: BattleUnit): BattleUnit | null {
  const enemies = units.filter((o) => isEnemyOf(u, o));
  let best: BattleUnit | null = null;
  let bestCount = 0;
  let bestHex: Hex = { row: 0, col: 0 };
  for (const o of enemies) {
    const count = enemies.filter((e) => distance(o.hex, e.hex) <= 1).length;
    const h = sideView(u.side, o.hex);
    const better =
      best === null ||
      count > bestCount ||
      (count === bestCount && (h.row < bestHex.row || (h.row === bestHex.row && h.col < bestHex.col)));
    if (better) {
      best = o;
      bestCount = count;
      bestHex = h;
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
