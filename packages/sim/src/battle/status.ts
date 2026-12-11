// Statuses and buffs: crowd control, heal reduction and timed stat buffs. Every rule about them lives
// here; combat, skills and later trait and item hooks call these helpers rather than re-implementing them.
import { BP, mulBp } from '../core/math';
import type { BattleCtx, BattleUnit, BuffStat, StunKind } from './types';

/** Stunned or frozen: the unit takes no action (it may still be busy or cast-locked on top of that). */
export function isDisabled(u: BattleUnit, t: number): boolean {
  return t < u.statuses.stunUntil || t < u.statuses.frozenUntil;
}

/** Immune to stun and frozen while `t < ccImmuneUntil`. */
export function isCcImmune(u: BattleUnit, t: number): boolean {
  return t < u.statuses.ccImmuneUntil;
}

/**
 * Stun or freeze for `ticks` and emit `status`. Blocked (false, no event) for dead or CC-immune units.
 * Never shortens a longer stun or freeze of the same kind. Stun and freeze have their own end ticks,
 * separate from `busyUntil`, so a cast or a move never shortens them either.
 */
export function applyStun(
  ctx: Pick<BattleCtx, 't' | 'emit'>,
  target: BattleUnit,
  ticks: number,
  kind: StunKind,
): boolean {
  const st = target.statuses;
  if (!target.alive || isCcImmune(target, ctx.t)) return false;
  const until = Math.max(kind === 'stun' ? st.stunUntil : st.frozenUntil, ctx.t + ticks);
  if (kind === 'stun') st.stunUntil = until;
  else st.frozenUntil = until;
  ctx.emit({ k: 'status', id: target.id, status: kind, value: ticks, until });
  return true;
}

/** A heal amount after heal reduction: x (BP - healReduceBp) / BP while `t < healReduceUntil`. Never negative. */
export function reducedHeal(target: BattleUnit, amount: number, t: number): number {
  const st = target.statuses;
  const a = Math.max(0, amount);
  return t < st.healReduceUntil ? mulBp(a, Math.max(0, BP - st.healReduceBp)) : a;
}

/**
 * Heals to `target` are cut by `bp` for `ticks`. Never weakens an active reduction: the stronger bp and
 * the later end win (one slot per unit). An expired reduction is replaced outright.
 */
export function applyHealReduction(target: BattleUnit, bp: number, ticks: number, t: number): void {
  const st = target.statuses;
  const active = t < st.healReduceUntil;
  st.healReduceBp = active ? Math.max(st.healReduceBp, bp) : bp;
  st.healReduceUntil = Math.max(st.healReduceUntil, t + ticks);
}

/** A stat including active buffs (`until > t`). Derived values (attack interval, damage) read this live. */
export function statWithBuffs(u: BattleUnit, stat: BuffStat, t: number): number {
  let v = u.stats[stat];
  for (const b of u.buffs) if (b.stat === stat && b.until > t) v += b.amount;
  return v;
}

/** Adds a buff active while `t < until = t + ticks`, dropping buffs that have already expired. */
export function addBuff(u: BattleUnit, stat: BuffStat, amount: number, ticks: number, t: number): void {
  u.buffs = u.buffs.filter((b) => b.until > t);
  u.buffs.push({ stat, amount, until: t + ticks });
}
