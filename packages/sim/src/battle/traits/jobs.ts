// The ten job traits. Each factory gets its reached level and side (R8) and reads every number as
// db.traits[id].params[name][level] (R19 j). Rulings R19 (a)-(i), R20 and R21 (a)-(b) fix the behaviour
// of each job.
// This file must not import skills.ts (skills -> init -> traits would make a cycle).
import { distance } from '../../core/hex';
import { clamp, idiv, mulBp } from '../../core/math';
import { MANA_PER_ATTACK } from '../../rules';
import { applyHealReduction, isDisabled } from '../status';
import type { AttackInfo, BattleCtx, BattleUnit, Side, TraitHookFactory } from '../types';
import {
  addPermanentBuff,
  allies,
  firedByJobUnit,
  isJobUnit,
  isPulseTick,
  jobUnits,
  param,
  splashAdjacent,
} from './common';

/** R19 (e) and R20: the duelist can answer: a job unit with hp > 0, not stunned or frozen, its attacker alive. */
function canCounter(ctx: BattleCtx, duelist: BattleUnit, attacker: BattleUnit, side: Side): boolean {
  return isJobUnit(ctx, duelist, side, 'duelist') && duelist.hp > 0 && !isDisabled(duelist, ctx.t) && attacker.alive;
}

/**
 * R19 (b): one hook's share of `asBonusBp`, kept per unit id. Setting it moves only that share, so
 * contributions from other hooks (other jobs, items) are never overwritten.
 */
function asShare(): (u: BattleUnit, next: number) => void {
  const given: number[] = [];
  return (u, next) => {
    u.asBonusBp += next - (given[u.id] ?? 0);
    given[u.id] = next;
  };
}

/** The living unit of `side` with the lowest hp / maxHp (cross-multiplied); ties go to the lowest id. */
function lowestHpShare(ctx: BattleCtx, side: Side): BattleUnit | null {
  let best: BattleUnit | null = null;
  for (const u of allies(ctx, side)) {
    if (best === null || u.hp * best.maxHp < best.hp * u.maxHp) best = u;
  }
  return best;
}

/** maxHp - hp, clamped to 0..maxHp (an alive unit can sit at hp <= 0 until the death phase). */
function missingHp(u: BattleUnit): number {
  return clamp(u.maxHp - u.hp, 0, u.maxHp);
}

export const jobHooks: Record<string, TraitHookFactory> = {
  /** R19 (i): at battleStart each job unit shields itself and every living ally on its 6 neighbours; shields stack. */
  shieldbearer: (level, side) => ({
    battleStart(ctx) {
      const amount = param(ctx, 'shieldbearer', 'shield', level);
      const ticks = param(ctx, 'shieldbearer', 'shieldTicks', level);
      for (const bearer of jobUnits(ctx, side, 'shieldbearer')) {
        for (const u of allies(ctx, side)) {
          if (distance(u.hex, bearer.hex) <= 1) ctx.addShield(u, amount, ticks);
        }
      }
    },
  }),

  /**
   * R19 (e): when a job unit survives a non-counter basic hit from a living attacker within its range,
   * queue a 'target' reaction (R25) that, once every hook of the triggering hit has run (whichever side it
   * belongs to), checks the guards again, then rolls counterBp (the only rng draw of any job) and counters (M5:
   * the roll is inside the reaction so the rng stream is side-independent). R20: a stunned or frozen duelist
   * neither rolls nor counters. The counter is a basic hit with isCounter, no attack event and nextAttackTick untouched, + MANA_PER_ATTACK.
   */
  duelist: (level, side) => ({
    afterBasicHit(ctx, atk) {
      const duelist = atk.target;
      const attacker = atk.attacker;
      if (atk.isCounter || !canCounter(ctx, duelist, attacker, side)) return;
      if (distance(duelist.hex, attacker.hex) > duelist.stats.range) return;
      ctx.queueReaction('target', () => {
        if (!canCounter(ctx, duelist, attacker, side)) return;
        // The roll happens here, not inline: reactions drain by role and FIFO, so the order of the rng draws does
        // not depend on which side's hooks ran first (R25).
        if (!ctx.rng.chance(param(ctx, 'duelist', 'counterBp', level))) return;
        ctx.basicHit(duelist, attacker, true);
        ctx.gainMana(duelist, MANA_PER_ATTACK);
      });
    },
  }),

  /**
   * R19 (c): when a hit fired by a job unit lands (R21 b: even after its death), the shooter's missing-hp
   * fraction sets its AS share (for the next interval) and that hit's lifesteal, paid in afterBasicHit as
   * mulBp(dealt, lifestealBp) (ctx.heal pays nothing to a dead unit).
   */
  berserker: (level, side) => {
    const setAs = asShare();
    /** Lifesteal fixed in modifyBasicAttack, paid in afterBasicHit of the same hit (matched by identity). */
    const pending: { atk: AttackInfo; bp: number }[] = [];
    return {
      modifyBasicAttack(ctx, atk) {
        const u = atk.attacker;
        if (!firedByJobUnit(ctx, u, side, 'berserker')) return;
        const missing = missingHp(u);
        const maxHp = Math.max(1, u.maxHp);
        setAs(u, idiv(param(ctx, 'berserker', 'maxAsBp', level) * missing, maxHp));
        const bp = idiv(param(ctx, 'berserker', 'maxLifestealBp', level) * missing, maxHp);
        if (bp > 0) pending.push({ atk, bp });
      },
      afterBasicHit(ctx, atk, dealt) {
        const i = pending.findIndex((p) => p.atk === atk);
        const entry = pending[i];
        if (entry === undefined) return;
        pending.splice(i, 1);
        ctx.heal(atk.attacker, atk.attacker, mulBp(dealt, entry.bp));
      },
    };
  },

  /** R19 (d): each landed basic hit fired by a job unit (counters included) adds a stack, up to maxStacks. */
  blademaster: (level, side) => {
    const setAs = asShare();
    const stacks: number[] = [];
    return {
      afterBasicHit(ctx, atk) {
        const u = atk.attacker;
        if (!firedByJobUnit(ctx, u, side, 'blademaster')) return;
        const n = Math.min((stacks[u.id] ?? 0) + 1, param(ctx, 'blademaster', 'maxStacks', level));
        stacks[u.id] = n;
        setAs(u, n * param(ctx, 'blademaster', 'asPerAttackBp', level));
      },
    };
  },

  /** A basic hit fired by a job unit (R21 b) gets bonusBp += dmgPerHexBp x max(0, distance - 1). */
  marksman: (level, side) => ({
    modifyBasicAttack(ctx, atk) {
      if (!firedByJobUnit(ctx, atk.attacker, side, 'marksman')) return;
      const hexes = Math.max(0, distance(atk.attacker.hex, atk.target.hex) - 1);
      atk.bonusBp += param(ctx, 'marksman', 'dmgPerHexBp', level) * hexes;
    },
  }),

  /**
   * R19 (f): after a basic hit fired by a job unit (R21 b), splashBp of the hit goes to the enemies next to the
   * target through the shared splashAdjacent (common.ts), which the gearworks masterwork also uses (R22 d).
   */
  artillery: (level, side) => ({
    afterBasicHit(ctx, atk) {
      if (!firedByJobUnit(ctx, atk.attacker, side, 'artillery')) return;
      splashAdjacent(ctx, atk, param(ctx, 'artillery', 'splashBp', level));
    },
  }),

  /** R19 (h): at battleStart job units get a permanent ap + apBonus buff. */
  sage: (level, side) => ({
    battleStart(ctx) {
      const ap = param(ctx, 'sage', 'apBonus', level);
      for (const u of jobUnits(ctx, side, 'sage')) addPermanentBuff(ctx, u, 'ap', ap);
    },
  }),

  /** R19 (g): one pulse per side while any job unit lives: every living ally gains manaPerPulse. */
  bard: (level, side) => ({
    tick(ctx) {
      if (!isPulseTick(ctx.t, param(ctx, 'bard', 'pulseTicks', level))) return;
      if (jobUnits(ctx, side, 'bard').length === 0) return;
      const mana = param(ctx, 'bard', 'manaPerPulse', level);
      for (const u of allies(ctx, side)) ctx.gainMana(u, mana);
    },
  }),

  /**
   * R19 (g): each pulse, each living job unit in id order heals the lowest hp% living ally (itself
   * included) for healPerPulse. Basic hits fired by job units (R21 b) apply heal reduction (status.ts).
   */
  herbalist: (level, side) => ({
    tick(ctx) {
      if (!isPulseTick(ctx.t, param(ctx, 'herbalist', 'pulseTicks', level))) return;
      const amount = param(ctx, 'herbalist', 'healPerPulse', level);
      for (const u of jobUnits(ctx, side, 'herbalist')) {
        const target = lowestHpShare(ctx, side);
        if (target !== null) ctx.heal(u, target, amount);
      }
    },
    afterBasicHit(ctx, atk) {
      if (!firedByJobUnit(ctx, atk.attacker, side, 'herbalist')) return;
      const bp = param(ctx, 'herbalist', 'healReduceBp', level);
      applyHealReduction(atk.target, bp, param(ctx, 'herbalist', 'healReduceTicks', level), ctx.t);
    },
  }),

  /**
   * R19 (h): at battleStart every living ally (commanders included) on the battle row of any job unit
   * gets a permanent ad + mulBp(its base ad, adBonusBp) buff, once however many commanders share the row.
   */
  commander: (level, side) => ({
    battleStart(ctx) {
      const rows = jobUnits(ctx, side, 'commander').map((u) => u.hex.row);
      const bp = param(ctx, 'commander', 'adBonusBp', level);
      for (const u of allies(ctx, side)) {
        if (rows.includes(u.hex.row)) addPermanentBuff(ctx, u, 'ad', mulBp(u.stats.ad, bp));
      }
    },
  }),
};
