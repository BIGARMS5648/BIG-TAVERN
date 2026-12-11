// frostfang (Task 10): frost stacks from basic hits freeze the target; a frozen enemy at low hp shatters.
// R22 (e) fixes the behaviour. This file must not import skills.ts (skills -> init -> traits cycle).
import { BP } from '../../core/math';
import type { BattleCtx, BattleUnit, Side, TraitHookFactory } from '../types';
import { firedByJobUnit, param } from './common';

const TRAIT = 'frostfang';

/** Frozen now (frozen, not stunned: only a freeze can shatter). */
function isFrozen(u: BattleUnit, t: number): boolean {
  return t < u.statuses.frozenUntil;
}

/**
 * Shatter (R22 e): a living, frozen enemy of `side` with 0 < hp and hp x BP <= maxHp x shatterBp drops to hp 0
 * at once; `killer` becomes its killer unless one is already set. The death phase removes it. A unit already at
 * hp <= 0 is dying anyway and does not shatter.
 */
function tryShatter(ctx: BattleCtx, side: Side, level: number, target: BattleUnit, killer: BattleUnit): void {
  if (!target.alive || target.side === side || !isFrozen(target, ctx.t) || target.hp <= 0) return;
  if (target.hp * BP > target.maxHp * param(ctx, TRAIT, 'shatterBp', level)) return;
  const hp = target.hp;
  target.hp = 0;
  if (target.killerId === null) target.killerId = killer.id;
  ctx.emit({ k: 'status', id: target.id, status: 'shatter', value: hp, until: 0 });
}

export const frostfangHooks: Record<string, TraitHookFactory> = {
  /**
   * Each basic hit fired by a frostfang unit (the R21 b shooter rule, counters included) adds 1 frost to a target
   * still at hp > 0 and emits `status frost` with the new count. At stacksToFreeze it calls applyStun(target,
   * freezeTicks, 'frozen'), then resets frost to 0 (emitting `frost 0`) whether or not the freeze landed; a landed
   * freeze is followed by a shatter check with the shooter as the killer. After any damage to a frozen enemy,
   * a shatter check with the damage source as the killer.
   */
  frostfang: (level, side) => ({
    afterDamage(ctx, target, src) {
      tryShatter(ctx, side, level, target, src);
    },
    afterBasicHit(ctx, atk) {
      const shooter = atk.attacker;
      const target = atk.target;
      if (!firedByJobUnit(ctx, shooter, side, TRAIT) || !target.alive || target.hp <= 0) return;
      const st = target.statuses;
      st.frost += 1;
      ctx.emit({ k: 'status', id: target.id, status: 'frost', value: st.frost, until: 0 });
      if (st.frost < param(ctx, TRAIT, 'stacksToFreeze', level)) return;
      const frozen = ctx.applyStun(target, param(ctx, TRAIT, 'freezeTicks', level), 'frozen');
      st.frost = 0;
      ctx.emit({ k: 'status', id: target.id, status: 'frost', value: 0, until: 0 });
      if (frozen) tryShatter(ctx, side, level, target, shooter);
    },
  }),
};
