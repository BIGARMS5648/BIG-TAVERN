// Helpers shared by the job, faction and item hook files. A "job unit" of a trait is a unit carrying that trait,
// whether the trait is a job or a faction (R19 a).
// This file must not import skills.ts (skills -> init -> traits would make a cycle).
import type { ContentDb } from '../../content/types';
import { distance } from '../../core/hex';
import { mulBp } from '../../core/math';
import { BATTLE_TICKS, OVERTIME_TICKS } from '../../rules';
import { hitRaw } from '../combat';
import { addBuff } from '../status';
import type { AttackInfo, BattleCtx, BattleUnit, BuffStat, Side } from '../types';

/** A buff with this `until` outlasts every battle, overtime included (R19 h). */
export const PERMANENT_UNTIL = BATTLE_TICKS + OVERTIME_TICKS + 1;

/** R19 (j): db.traits[trait].params[name][level]; throws when it is missing. The one param lookup of the sim. */
export function traitParam(db: ContentDb, trait: string, name: string, level: number): number {
  const def = Object.hasOwn(db.traits, trait) ? db.traits[trait] : undefined;
  const v = def?.params[name]?.[level];
  if (v === undefined) throw new Error(`trait "${trait}" has no param "${name}" at level ${level}`);
  return v;
}

/** traitParam for the battle's own db. */
export function param(ctx: BattleCtx, trait: string, name: string, level: number): number {
  return traitParam(ctx.db, trait, name, level);
}

/**
 * R21 (b): a non-summoned unit of `side` whose definition carries `trait`, alive or not. Attacker-side
 * effects use this, because a ranged shot still lands after its shooter has died.
 */
export function firedByJobUnit(ctx: BattleCtx, u: BattleUnit, side: Side, trait: string): boolean {
  return !u.summoned && u.side === side && (ctx.db.units[u.unitId]?.traits.includes(trait) ?? false);
}

/** R19 (a): a living job unit. Targets of job effects, pulses and setup hooks use this. */
export function isJobUnit(ctx: BattleCtx, u: BattleUnit, side: Side, trait: string): boolean {
  return u.alive && firedByJobUnit(ctx, u, side, trait);
}

/** The side's living job units, in id order. */
export function jobUnits(ctx: BattleCtx, side: Side, trait: string): BattleUnit[] {
  return ctx.units.filter((u) => isJobUnit(ctx, u, side, trait));
}

/** Living units of `side`, in id order. */
export function allies(ctx: BattleCtx, side: Side): BattleUnit[] {
  return ctx.units.filter((u) => u.alive && u.side === side);
}

/** R19 (g): pulses fire at t = k x pulseTicks for k >= 1 (never at t = 0). Item regen uses the same rule (R24 j). */
export function isPulseTick(t: number, pulseTicks: number): boolean {
  return pulseTicks > 0 && t > 0 && t % pulseTicks === 0;
}

export function addPermanentBuff(ctx: BattleCtx, u: BattleUnit, stat: BuffStat, amount: number): void {
  addBuff(u, stat, amount, PERMANENT_UNTIL - ctx.t, ctx.t);
}

/**
 * The artillery splash (R19 f, R20 3), shared by artillery and the gearworks masterwork (R22 d): splashBp of the
 * pre-mitigation hit after crit and modifiers (hitRaw, combat.ts) goes as physical, non-basic damage with the
 * hit's crit flag to each living enemy of the attacker next to the target, in unit id order.
 * The splash is not a basic hit, so it never splashes again. A 0 splash is skipped (no damage call, no event).
 */
export function splashAdjacent(ctx: BattleCtx, atk: AttackInfo, splashBp: number): void {
  const a = atk.attacker;
  const raw = mulBp(hitRaw(atk), splashBp);
  if (raw <= 0) return;
  const hit = ctx.units.filter((e) => e.alive && e.side !== a.side && distance(e.hex, atk.target.hex) === 1);
  for (const e of hit) ctx.dealDamage(a, e, raw, 'physical', { isBasic: false, crit: atk.crit });
}
