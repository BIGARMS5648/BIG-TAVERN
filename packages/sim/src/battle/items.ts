// Item effects (Task 11). One factory per effect key; buildHooks (init.ts) makes one instance per item copy (R8),
// so several copies stack by running once each (R24 b). R24 fixes every value and hook point.
// Attacker-side effects follow the shooter (R21 b, R24 c): they act on hits fired by the holder even after it died.
// Holder-side effects (reflect, startShield, ccImmuneEarly, regen) need the holder standing: alive with hp > 0.
// Only the crit roll of a basic hit (everyThirdDouble's extra hit, via ctx.basicHit) draws from the rng; no item
// rolls anything itself.
// This file must not import skills.ts (skills -> init -> traits -> items would make a cycle).
import { mulBp } from '../core/math';
import { hitRaw } from './combat';
import { isDisabled } from './status';
import { isPulseTick } from './traits/common';
import type { BattleUnit, ItemHookFactory } from './types';

/** bonusAttackDamage: added to the bonusBp of every basic hit the holder fires. */
const BONUS_ATTACK_DAMAGE_BP = 1500;
/** everyThirdDouble: every DOUBLE_EVERY-th landed non-counter basic hit of the holder strikes once more. */
const DOUBLE_EVERY = 3;
/** extraManaOnAttack: mana per landed non-counter basic hit of the holder. */
const EXTRA_MANA_ON_ATTACK = 3;
/** manaAfterCast: mana once the cast lock of each cast ends. */
const MANA_AFTER_CAST = 15;
/** reflect: share of the pre-mitigation hit sent back as magic damage. */
const REFLECT_BP = 2000;
/** startShield: a shield of START_SHIELD for START_SHIELD_TICKS at battle start. */
const START_SHIELD = 300;
const START_SHIELD_TICKS = 160;
/** ccImmuneEarly: immune to stun and frozen while t < CC_IMMUNE_UNTIL. */
const CC_IMMUNE_UNTIL = 200;
/** regen: every REGEN_EVERY_TICKS ticks (from t = REGEN_EVERY_TICKS on) heals REGEN_MAX_HP_BP of max hp. */
const REGEN_EVERY_TICKS = 20;
const REGEN_MAX_HP_BP = 200;
/** manaOnCrit: mana per landed non-counter basic crit of the holder. */
const MANA_ON_CRIT = 5;
/** lifesteal: share of any damage the holder deals that heals it. */
const LIFESTEAL_BP = 2000;

/** Alive and above 0 hp: neither dead nor dying (an alive unit may sit at hp <= 0 until the death phase). */
function standing(u: BattleUnit): boolean {
  return u.alive && u.hp > 0;
}

export const itemEffectHooks: Record<string, ItemHookFactory> = {
  /** R24 (e): every basic hit fired by the holder, counters and extra hits included, gets bonusBp += 1500. */
  bonusAttackDamage: (holder) => ({
    modifyBasicAttack(_ctx, atk) {
      if (atk.attacker === holder) atk.bonusBp += BONUS_ATTACK_DAMAGE_BP;
    },
  }),

  /**
   * R24 (d): counts the landed non-counter basic hits fired by the holder, even after it died (R24 c). Every 3rd
   * queues one extra ctx.basicHit(holder, same target, isCounter true) as an 'attacker' reaction (R21 a, R25), so it
   * comes after the hit's 'target' reactions (a counter, a reflect) on either side. It has no attack event and no
   * attack mana, is never countered, and advances no "every Nth" count. At drain it is skipped if the holder is dead
   * (the alive flag, as the engine uses the word), the holder is stunned or frozen (R26: an extra hit is
   * an action), or the target is no longer standing (an empty hit, skipped as R23 (2) does); a holder that a reflect of the same hit took to hp <= 0 still strikes (R25 2).
   */
  everyThirdDouble: (holder) => {
    let hits = 0;
    return {
      afterBasicHit(ctx, atk) {
        if (atk.attacker !== holder || atk.isCounter) return;
        hits += 1;
        if (hits % DOUBLE_EVERY !== 0) return;
        const target = atk.target;
        ctx.queueReaction('attacker', () => {
          if (holder.alive && !isDisabled(holder, ctx.t) && standing(target)) ctx.basicHit(holder, target, true);
        });
      },
    };
  },

  /** R24 (f): +3 mana when a non-counter basic hit fired by the holder lands. */
  extraManaOnAttack: (holder) => ({
    afterBasicHit(ctx, atk) {
      if (atk.attacker === holder && !atk.isCounter) ctx.gainMana(holder, EXTRA_MANA_ON_ATTACK);
    },
  }),

  /** R24 (g): gainMana is blocked during the cast lock, so the +15 is scheduled for the tick the lock ends. */
  manaAfterCast: (holder) => ({
    afterCast(ctx, caster) {
      if (caster === holder) ctx.schedule(holder.castLockUntil, () => ctx.gainMana(holder, MANA_AFTER_CAST));
    },
  }),

  /**
   * R24 (h): a basic hit (counters and extra hits included) on the standing holder from a living attacker queues
   * mulBp(hitRaw, 2000) as magic, non-basic damage back to the attacker as a 'target' reaction (R21 a, R25), so it
   * drains before the attacker's extra hit on either side; a 0 amount queues nothing. Reflect damage is not a basic
   * hit, so it is never reflected. At drain it is dropped if the attacker is already at hp <= 0 (an empty hit, as
   * R20 (3) and R23 (2) skip them).
   */
  reflect: (holder) => ({
    afterBasicHit(ctx, atk) {
      const attacker = atk.attacker;
      if (atk.target !== holder || !standing(holder) || !attacker.alive) return;
      const amount = mulBp(hitRaw(atk), REFLECT_BP);
      if (amount <= 0) return;
      ctx.queueReaction('target', () => {
        if (standing(attacker)) ctx.dealDamage(holder, attacker, amount, 'magic', { isBasic: false });
      });
    },
  }),

  /** R24 (i): at battle start a standing holder gets a 300 shield for 160 ticks. */
  startShield: (holder) => ({
    battleStart(ctx) {
      if (standing(holder)) ctx.addShield(holder, START_SHIELD, START_SHIELD_TICKS);
    },
  }),

  /** R24 (i): at battle start a standing holder becomes immune to stun and frozen until tick 200 (exclusive). */
  ccImmuneEarly: (holder) => ({
    battleStart() {
      const st = holder.statuses;
      if (standing(holder)) st.ccImmuneUntil = Math.max(st.ccImmuneUntil, CC_IMMUNE_UNTIL);
    },
  }),

  /** R24 (j): at t = 20k (k >= 1) a standing holder heals itself mulBp(maxHp, 200) through ctx.heal. */
  regen: (holder) => ({
    tick(ctx) {
      if (!isPulseTick(ctx.t, REGEN_EVERY_TICKS) || !standing(holder)) return;
      ctx.heal(holder, holder, mulBp(holder.maxHp, REGEN_MAX_HP_BP));
    },
  }),

  /** R24 (f): +5 mana when a non-counter basic crit fired by the holder lands. */
  manaOnCrit: (holder) => ({
    afterBasicHit(ctx, atk) {
      if (atk.attacker === holder && !atk.isCounter && atk.crit) ctx.gainMana(holder, MANA_ON_CRIT);
    },
  }),

  /**
   * R24 (k): after any damage the holder deals (basic hits, skills, splash, reflect), it heals mulBp(dealt, 2000)
   * through ctx.heal, which pays nothing to a dead or dying holder.
   */
  lifesteal: (holder) => ({
    afterDamage(ctx, _target, src, dealt) {
      if (src === holder && dealt > 0) ctx.heal(holder, holder, mulBp(dealt, LIFESTEAL_BP));
    },
  }),
};
