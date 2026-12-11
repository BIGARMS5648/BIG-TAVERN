// The ten job traits. Each factory gets its reached level and side (R8) and reads every number as
// db.traits[id].params[name][level] (R19 j). Rulings R19 (a)-(i) fix the behaviour of each job.
// This file must not import skills.ts (skills -> init -> traits would make a cycle).
import { distance } from '../../core/hex';
import { BP, clamp, idiv, mulBp } from '../../core/math';
import { BATTLE_TICKS, MANA_PER_ATTACK, OVERTIME_TICKS } from '../../rules';
import { addBuff, applyHealReduction, isDisabled } from '../status';
import type { AttackInfo, BattleCtx, BattleUnit, BuffStat, Side, TraitHookFactory } from '../types';

/** A buff with this `until` outlasts every battle, overtime included (R19 h). */
const PERMANENT_UNTIL = BATTLE_TICKS + OVERTIME_TICKS + 1;

function param(ctx: BattleCtx, trait: string, name: string, level: number): number {
  const v = ctx.db.traits[trait]?.params[name]?.[level];
  if (v === undefined) throw new Error(`battle: trait "${trait}" has no param "${name}" at level ${level}`);
  return v;
}

/** R19 (a): a living, non-summoned unit of `side` whose definition carries `trait`. */
function isJobUnit(ctx: BattleCtx, u: BattleUnit, side: Side, trait: string): boolean {
  return u.alive && !u.summoned && u.side === side && (ctx.db.units[u.unitId]?.traits.includes(trait) ?? false);
}

/** The side's job units, in id order. */
function jobUnits(ctx: BattleCtx, side: Side, trait: string): BattleUnit[] {
  return ctx.units.filter((u) => isJobUnit(ctx, u, side, trait));
}

/** Living units of `side`, in id order. */
function allies(ctx: BattleCtx, side: Side): BattleUnit[] {
  return ctx.units.filter((u) => u.alive && u.side === side);
}

/** R19 (g): pulses fire at t = k x pulseTicks for k >= 1. */
function isPulseTick(t: number, pulseTicks: number): boolean {
  return pulseTicks > 0 && t > 0 && t % pulseTicks === 0;
}

function addPermanentBuff(ctx: BattleCtx, u: BattleUnit, stat: BuffStat, amount: number): void {
  addBuff(u, stat, amount, PERMANENT_UNTIL - ctx.t, ctx.t);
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
   * roll counterBp (the only rng draw of any job) and on success hit back at once: isCounter, no attack
   * event, nextAttackTick untouched, + MANA_PER_ATTACK mana. R20: a stunned or frozen duelist neither
   * rolls nor counters.
   */
  duelist: (level, side) => ({
    afterBasicHit(ctx, atk) {
      const duelist = atk.target;
      const attacker = atk.attacker;
      if (atk.isCounter || !isJobUnit(ctx, duelist, side, 'duelist') || duelist.hp <= 0 || !attacker.alive) return;
      if (isDisabled(duelist, ctx.t) || distance(duelist.hex, attacker.hex) > duelist.stats.range) return;
      if (!ctx.rng.chance(param(ctx, 'duelist', 'counterBp', level))) return;
      ctx.basicHit(duelist, attacker, true);
      ctx.gainMana(duelist, MANA_PER_ATTACK);
    },
  }),

  /**
   * R19 (c): when a job unit's hit lands, its missing-hp fraction sets its AS share (for the next
   * interval) and that hit's lifesteal, paid in afterBasicHit as mulBp(dealt, lifestealBp).
   */
  berserker: (level, side) => {
    const setAs = asShare();
    /** Lifesteal fixed in modifyBasicAttack, paid in afterBasicHit of the same hit (matched by identity). */
    const pending: { atk: AttackInfo; bp: number }[] = [];
    return {
      modifyBasicAttack(ctx, atk) {
        const u = atk.attacker;
        if (!isJobUnit(ctx, u, side, 'berserker')) return;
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

  /** R19 (d): each landed basic hit by a job unit (counters included) adds a stack, up to maxStacks. */
  blademaster: (level, side) => {
    const setAs = asShare();
    const stacks: number[] = [];
    return {
      afterBasicHit(ctx, atk) {
        const u = atk.attacker;
        if (!isJobUnit(ctx, u, side, 'blademaster')) return;
        const n = Math.min((stacks[u.id] ?? 0) + 1, param(ctx, 'blademaster', 'maxStacks', level));
        stacks[u.id] = n;
        setAs(u, n * param(ctx, 'blademaster', 'asPerAttackBp', level));
      },
    };
  },

  /** A job unit's basic hit gets bonusBp += dmgPerHexBp x max(0, distance - 1). */
  marksman: (level, side) => ({
    modifyBasicAttack(ctx, atk) {
      if (!isJobUnit(ctx, atk.attacker, side, 'marksman')) return;
      const hexes = Math.max(0, distance(atk.attacker.hex, atk.target.hex) - 1);
      atk.bonusBp += param(ctx, 'marksman', 'dmgPerHexBp', level) * hexes;
    },
  }),

  /**
   * R19 (f): after a job unit's basic hit, splashBp of the pre-mitigation hit (after crit and modifiers)
   * goes as physical, non-basic damage to each living enemy next to the target, in id order. The splash
   * is not a basic hit, so it never splashes again. R20: a 0 splash is skipped (no damage call, no event).
   */
  artillery: (level, side) => ({
    afterBasicHit(ctx, atk) {
      const a = atk.attacker;
      if (!isJobUnit(ctx, a, side, 'artillery')) return;
      const raw = mulBp(mulBp(atk.raw, BP + atk.bonusBp), param(ctx, 'artillery', 'splashBp', level));
      if (raw <= 0) return;
      const hit = ctx.units.filter((e) => e.alive && e.side !== a.side && distance(e.hex, atk.target.hex) === 1);
      for (const e of hit) ctx.dealDamage(a, e, raw, 'physical', { isBasic: false, crit: atk.crit });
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
   * included) for healPerPulse. Job units' basic hits apply heal reduction (status.ts).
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
      if (!isJobUnit(ctx, atk.attacker, side, 'herbalist')) return;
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
