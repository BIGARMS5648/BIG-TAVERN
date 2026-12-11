import { distance } from '../core/hex';
import { BP, clamp, idiv, mulBp } from '../core/math';
import {
  BATTLE_TICKS,
  MANA_FROM_DAMAGE_BP,
  MANA_FROM_DAMAGE_CAP,
  MANA_PER_ATTACK,
  MELEE_WINDUP_TICKS,
  MITIGATION_BASE,
  OVERTIME_AMP_BP_PER_SECOND,
  PROJECTILE_TICKS_PER_HEX,
  TICKS_PER_SECOND,
} from '../rules';
import { attackIntervalTicks } from './stats';
import { isDisabled, reducedHeal, statWithBuffs } from './status';
import type { AttackInfo, BattleCtx, BattleHooks, BattleUnit, DamageOpts, DamageType, ReactionRole } from './types';

/** The reactions one basic hit queued during its own resolution, by role (R25). */
export type HitReactions = Record<ReactionRole, (() => void)[]>;

/** The engine's view of the ctx: the public ctx plus what only the engine touches. */
export interface EngineCtx extends BattleCtx {
  t: number;
  readonly hooks: readonly BattleHooks[];
  /** Reactions waiting for the outermost basic hit to finish its afterBasicHit loop, in run order (R21a, R25). */
  readonly reactions: (() => void)[];
  /** The reactions of the innermost basic hit whose damage and hooks are resolving now; null between hits. */
  hitReactions: HitReactions | null;
  /** basicHit calls currently resolving, nested ones included. */
  hitDepth: number;
}

/** Attack interval with asBp = stats.asBp + active asBp buffs + asBonusBp (R1). */
export function attackInterval(u: BattleUnit, t: number): number {
  return attackIntervalTicks({ ...u.stats, asBp: statWithBuffs(u, 'asBp', t) + u.asBonusBp });
}

/** Sets mana clamped to 0..maxMana and emits `mana` when it changes. Ignores the cast lock. */
export function setMana(ctx: EngineCtx, u: BattleUnit, value: number): void {
  const v = clamp(value, 0, u.stats.maxMana);
  if (v === u.mana) return;
  u.mana = v;
  ctx.emit({ k: 'mana', id: u.id, value: v });
}

/** Mana gain: nothing while dead or cast-locked (`t < castLockUntil`); capped at maxMana. */
export function gainMana(ctx: EngineCtx, u: BattleUnit, amount: number): void {
  if (!u.alive || ctx.t < u.castLockUntil) return;
  setMana(ctx, u, u.mana + amount);
}

function mitigate(target: BattleUnit, raw: number, dmg: DamageType, t: number): number {
  const r = Math.max(0, raw);
  if (dmg === 'true') return r;
  // Negative armor or mr (after buffs) is clamped to 0: it never amplifies damage.
  const resist = Math.max(0, statWithBuffs(target, dmg === 'physical' ? 'armor' : 'mr', t));
  return idiv(r * MITIGATION_BASE, MITIGATION_BASE + resist);
}

/** Overtime: x (BP + amp x whole seconds into overtime) / BP from BATTLE_TICKS on. */
export function overtimeAmp(amount: number, t: number): number {
  if (t < BATTLE_TICKS) return amount;
  const seconds = idiv(t - BATTLE_TICKS, TICKS_PER_SECOND);
  return mulBp(amount, BP + OVERTIME_AMP_BP_PER_SECOND * seconds);
}

/**
 * Mitigation by type -> overtime amp -> shields (soonest expiry first) -> hp. Emits one `damage`
 * event, gives the target mana for the damage taken, then calls `afterDamage` hooks.
 * The amount dealt (R10, no overkill) is the shield-absorbed part plus the hp actually removed:
 * absorbed + min(max(0, hp before), rest). It is what the event, the mana gain, the hooks and the
 * return value carry; hp itself still drops by the full rest. 0 if the target is not alive.
 */
export function dealDamage(
  ctx: EngineCtx,
  src: BattleUnit,
  target: BattleUnit,
  raw: number,
  dmg: DamageType,
  opts: DamageOpts = {},
): number {
  if (!target.alive) return 0;
  const flags = { isBasic: opts.isBasic ?? false, crit: opts.crit ?? false };
  const total = overtimeAmp(mitigate(target, raw, dmg, ctx.t), ctx.t);
  let rest = total;
  // Stable sort: soonest expiry first, insertion order among equals.
  const shields = target.shields.filter((s) => s.until > ctx.t).sort((a, b) => a.until - b.until);
  for (const s of shields) {
    const take = Math.min(s.amount, rest);
    s.amount -= take;
    rest -= take;
  }
  target.shields = shields.filter((s) => s.amount > 0);
  const absorbed = total - rest;
  const hpBefore = target.hp;
  target.hp -= rest;
  if (hpBefore > 0 && target.hp <= 0 && target.killerId === null) target.killerId = src.id;
  const dealt = absorbed + Math.min(Math.max(0, hpBefore), rest);
  ctx.emit({ k: 'damage', id: target.id, src: src.id, amount: dealt, dmg, crit: flags.crit, absorbed });
  gainMana(ctx, target, Math.min(MANA_FROM_DAMAGE_CAP, mulBp(dealt, MANA_FROM_DAMAGE_BP)));
  for (const h of ctx.hooks) h.afterDamage?.(ctx, target, src, dealt, dmg, flags);
  return dealt;
}

/**
 * The one heal path (skills, traits, items): heal reduction (status.ts) first, then capped at maxHp.
 * Units at hp <= 0 are dying and get nothing.
 */
export function heal(ctx: EngineCtx, src: BattleUnit, target: BattleUnit, amount: number): number {
  if (!target.alive || target.hp <= 0) return 0;
  const healed = Math.min(reducedHeal(target, amount, ctx.t), target.maxHp - target.hp);
  if (healed <= 0) return 0;
  target.hp += healed;
  ctx.emit({ k: 'heal', id: target.id, src: src.id, amount: healed });
  return healed;
}

/** Adds a shield lasting `ticks`, keeping `shields` sorted by expiry (stable for equal expiry). */
export function addShield(ctx: EngineCtx, target: BattleUnit, amount: number, ticks: number): void {
  if (!target.alive || amount <= 0) return;
  const until = ctx.t + ticks;
  const list = target.shields.filter((s) => s.until > ctx.t);
  let i = list.length;
  while (i > 0 && (list[i - 1]?.until ?? 0) > until) i--;
  list.splice(i, 0, { amount, until });
  target.shields = list;
  ctx.emit({ k: 'shield', id: target.id, amount, until });
}

/**
 * A basic hit's pre-mitigation amount after crit and every modifyBasicAttack hook (R9): mulBp(raw, BP + bonusBp).
 * basicHit deals this; the artillery splash and the reflect item take their share of it.
 */
export function hitRaw(atk: Pick<AttackInfo, 'raw' | 'bonusBp'>): number {
  return mulBp(atk.raw, BP + atk.bonusBp);
}

/**
 * Queues `fn` under `role` for the basic hit resolving now; at the end of the queue when a running reaction queues
 * it outside any hit; at once outside any basic hit (R21a, R25, see BattleCtx.queueReaction).
 */
export function queueReaction(ctx: EngineCtx, role: ReactionRole, fn: () => void): void {
  if (ctx.hitReactions !== null) ctx.hitReactions[role].push(fn);
  else if (ctx.hitDepth > 0) ctx.reactions.push(fn);
  else fn();
}

/**
 * Resolves one basic hit now (R9): crit roll, AttackInfo, modifyBasicAttack hooks,
 * raw' = mulBp(raw, BP + bonusBp), physical damage, afterBasicHit hooks. The reactions this hit queued then join
 * the queue as one group, 'target' before 'attacker' (R25). The outermost hit runs the queue in order, including
 * any reactions that join it while it runs (R21a).
 */
export function basicHit(ctx: EngineCtx, attacker: BattleUnit, target: BattleUnit, isCounter: boolean): number {
  if (!target.alive) return 0;
  ctx.hitDepth += 1;
  const enclosing = ctx.hitReactions;
  const own: HitReactions = { target: [], attacker: [] };
  ctx.hitReactions = own;
  const ad = statWithBuffs(attacker, 'ad', ctx.t);
  const crit = ctx.rng.chance(attacker.stats.critBp);
  const info: AttackInfo = {
    attacker,
    target,
    raw: crit ? mulBp(ad, attacker.stats.critDmgBp) : ad,
    crit,
    bonusBp: 0,
    isCounter,
  };
  for (const h of ctx.hooks) h.modifyBasicAttack?.(ctx, info);
  const dealt = dealDamage(ctx, attacker, target, hitRaw(info), 'physical', { isBasic: true, crit: info.crit });
  for (const h of ctx.hooks) h.afterBasicHit?.(ctx, info, dealt);
  ctx.hitReactions = enclosing;
  ctx.reactions.push(...own.target, ...own.attacker);
  if (ctx.hitDepth === 1) {
    for (let i = 0; i < ctx.reactions.length; i++) (ctx.reactions[i] as () => void)();
    ctx.reactions.length = 0;
  }
  ctx.hitDepth -= 1;
  return dealt;
}

/**
 * Starts a basic attack: +mana for the attacker, next attack after the attack interval, and the hit
 * scheduled for t + windup (melee: range <= 1) or t + 2 x distance (ranged). A melee hit is
 * cancelled if the attacker is dead, stunned or frozen when it lands (a projectile in flight still lands); any hit on a dead target fizzles.
 */
export function startAttack(ctx: EngineCtx, u: BattleUnit, target: BattleUnit): void {
  u.attackCount += 1;
  gainMana(ctx, u, MANA_PER_ATTACK);
  u.nextAttackTick = ctx.t + attackInterval(u, ctx.t);
  const melee = u.stats.range <= 1;
  const hitAt = melee ? ctx.t + MELEE_WINDUP_TICKS : ctx.t + PROJECTILE_TICKS_PER_HEX * distance(u.hex, target.hex);
  ctx.emit({ k: 'attack', id: u.id, target: target.id, hitAt });
  ctx.schedule(hitAt, () => {
    if (melee && (!u.alive || isDisabled(u, ctx.t))) return;
    if (!target.alive) return;
    basicHit(ctx, u, target, false);
  });
}
