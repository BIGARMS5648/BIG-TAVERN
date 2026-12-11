// backalley (Task 10): leap behind the enemy lines at the start of battle; every 4th hit rolls the dice.
// R22 (b) and (f) fix the behaviour; lootBp belongs to the match layer (Task 14). This file must not import
// skills.ts (skills -> init -> traits cycle).
import { distance } from '../../core/hex';
import { mulBp } from '../../core/math';
import { leapTo } from '../movement';
import type { BattleCtx, BattleUnit, TraitHookFactory } from '../types';
import { firedByJobUnit, jobUnits, param } from './common';

const TRAIT = 'backalley';
/** Every DICE_EVERY-th landed non-counter basic hit of a backalley unit rolls the dice. */
const DICE_EVERY = 4;
/** The die: ctx.rng.int(DICE_FACES); the face DICE_SIX (a six) adds the dice damage. */
const DICE_FACES = 6;
const DICE_SIX = 5;

/** The living non-summoned enemy of `u` farthest from u's hex; ties go to the lowest id (R22 b). */
function farthestGuestEnemy(ctx: BattleCtx, u: BattleUnit): BattleUnit | null {
  let best: BattleUnit | null = null;
  let bestDist = 0;
  for (const o of ctx.units) {
    if (!o.alive || o.summoned || o.side === u.side) continue;
    const d = distance(u.hex, o.hex);
    if (best === null || d > bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

export const backalleyHooks: Record<string, TraitHookFactory> = {
  /**
   * preBattle (R22 b): each living backalley unit, in id order, leaps to the nearest free hex to the farthest
   * non-summoned living enemy, searched in its side's frame (leapTo, R13), emitting `leap`; with no free hex it
   * stays put. afterBasicHit (R22 f): landed non-counter basic hits fired by each backalley unit (the R21 b
   * shooter rule) are counted per unit; only every 4th rolls ctx.rng.int(6), and a six (5) deals
   * mulBp(ad incl. buffs, diceBp) true, non-basic damage to the hit's target. R23: the roll always happens on
   * every 4th hit (rng order unchanged), but a six deals nothing and emits nothing when the target is already at
   * hp <= 0 (the hit killed it) or the amount is 0, as R20 (3) does for the splash.
   */
  backalley: (level, side) => {
    /** Landed non-counter basic hits per unit id, this battle. */
    const hits: number[] = [];
    return {
      preBattle(ctx) {
        for (const u of jobUnits(ctx, side, TRAIT)) {
          const target = farthestGuestEnemy(ctx, u);
          if (target !== null) leapTo(ctx, u, target.hex);
        }
      },
      afterBasicHit(ctx, atk) {
        const a = atk.attacker;
        if (atk.isCounter || !firedByJobUnit(ctx, a, side, TRAIT)) return;
        const n = (hits[a.id] ?? 0) + 1;
        hits[a.id] = n;
        if (n % DICE_EVERY !== 0 || ctx.rng.int(DICE_FACES) !== DICE_SIX) return;
        const amount = mulBp(ctx.stat(a, 'ad'), param(ctx, TRAIT, 'diceBp', level));
        if (amount <= 0 || atk.target.hp <= 0) return;
        ctx.dealDamage(a, atk.target, amount, 'true', { isBasic: false });
      },
    };
  },
};
