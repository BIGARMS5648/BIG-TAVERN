// Skill casting: target resolution, areas, amounts and the effect kinds of `EffectDef`.
import type { Amount, Area, EffectDef, SkillDef, Tri } from '../content/types';
import { distance, hexKey, line, sideView, stepBeyond, type Hex } from '../core/hex';
import { idiv, mulBp } from '../core/math';
import { AP_SCALE_BASE, CAST_LOCK_TICKS, summonStageScalingBp } from '../rules';
import { setMana, type EngineCtx } from './combat';
import { unitDef } from './init';
import { leapTo } from './movement';
import { addBuff, statWithBuffs } from './status';
import { densestEnemy, farthestEnemy, lowestHpAlly, nearestEnemy, nearestUnit } from './targeting';
import type { BattleUnit, Side, Star } from './types';

/** Which units an effect may touch: damage, stun and chain hit enemies; heal, shield, buff and mana go to allies. */
type Team = 'enemy' | 'ally';

/** A Tri value for the caster's star (index star - 1). */
function byStar(v: Tri, star: Star): number {
  return star === 1 ? v[0] : star === 2 ? v[1] : v[2];
}

/** flat: base; ap: base x ap / 100; adBp: ad x base / BP. ap and ad include active buffs. Floored. */
function amountOf(ctx: EngineCtx, caster: BattleUnit, a: Amount): number {
  const base = byStar(a.base, caster.star);
  if (a.scale === 'flat') return base;
  if (a.scale === 'ap') return idiv(base * statWithBuffs(caster, 'ap', ctx.t), AP_SCALE_BASE);
  return mulBp(statWithBuffs(caster, 'ad', ctx.t), base);
}

/**
 * The skill's target:
 * - current: the caster's stored target while alive, else the nearest enemy
 * - farthest, densest: the enemy finders in targeting.ts
 * - lowestHpAlly: the caster's side, caster included
 * - self: the caster
 */
function skillTarget(ctx: EngineCtx, caster: BattleUnit, target: SkillDef['target']): BattleUnit | null {
  switch (target) {
    case 'current': {
      const cur = caster.targetId === null ? undefined : ctx.units[caster.targetId];
      return cur !== undefined && cur.alive ? cur : nearestEnemy(ctx.units, caster);
    }
    case 'farthest':
      return farthestEnemy(ctx.units, caster);
    case 'lowestHpAlly':
      return lowestHpAlly(ctx.units, caster);
    case 'self':
      return caster;
    case 'densest':
      return densestEnemy(ctx.units, caster);
  }
}

/** `line(from, toward, length)` computed in `side`'s frame, so a direction tie breaks the mirrored way for side 1. */
function sideLine(side: Side, from: Hex, toward: Hex, length: number): Hex[] {
  return line(sideView(side, from), sideView(side, toward), length).map((h) => sideView(side, h));
}

/** Living units in the area, in id order, filtered to the effect's team relative to the caster. */
function affected(ctx: EngineCtx, caster: BattleUnit, target: BattleUnit | null, area: Area, team: Team): BattleUnit[] {
  let inArea: (u: BattleUnit) => boolean;
  switch (area.shape) {
    case 'target':
      inArea = (u) => u === target;
      break;
    case 'self':
      inArea = (u) => u === caster;
      break;
    case 'radius': {
      const center = area.center === 'self' ? caster : target;
      if (center === null) return [];
      const at = center.hex;
      inArea = (u) => distance(at, u.hex) <= area.r;
      break;
    }
    case 'line': {
      if (target === null) return [];
      const keys = sideLine(caster.side, caster.hex, target.hex, area.length).map(hexKey);
      inArea = (u) => keys.includes(hexKey(u.hex));
      break;
    }
    case 'allAllies':
      inArea = (u) => u.side === caster.side;
      break;
  }
  const onTeam = (u: BattleUnit) => (team === 'ally' ? u.side === caster.side : u.side !== caster.side);
  return ctx.units.filter((u) => u.alive && onTeam(u) && inArea(u));
}

/**
 * behindTarget: one step past the target along line(caster, target), in the caster's side frame; the
 * target's own hex when that step is off the board.
 */
function behind(caster: BattleUnit, target: BattleUnit): Hex {
  const side = caster.side;
  const beyond = stepBeyond(sideView(side, caster.hex), sideView(side, target.hex));
  return beyond === null ? { row: target.hex.row, col: target.hex.col } : sideView(side, beyond);
}

type ChainEffect = Extract<EffectDef, { kind: 'chain' }>;

/** Hits `first`, then the nearest enemy not yet hit from the last unit hit (ties lowest id), up to `bounces` more. */
function chain(ctx: EngineCtx, caster: BattleUnit, first: BattleUnit, amount: number, e: ChainEffect): void {
  const hit: boolean[] = [];
  let cur: BattleUnit | null = first;
  for (let left = byStar(e.bounces, caster.star); cur !== null; left--) {
    ctx.dealDamage(caster, cur, amount, e.dmg);
    hit[cur.id] = true;
    if (left <= 0) return;
    cur = nearestUnit(ctx.units, cur.hex, (o) => o.alive && o.side !== caster.side && hit[o.id] !== true);
  }
}

function applyEffect(ctx: EngineCtx, caster: BattleUnit, target: BattleUnit | null, e: EffectDef): void {
  switch (e.kind) {
    case 'damage': {
      const amount = amountOf(ctx, caster, e.amount);
      for (const u of affected(ctx, caster, target, e.area, 'enemy')) ctx.dealDamage(caster, u, amount, e.dmg);
      return;
    }
    case 'heal': {
      const amount = amountOf(ctx, caster, e.amount);
      for (const u of affected(ctx, caster, target, e.area, 'ally')) ctx.heal(caster, u, amount);
      return;
    }
    case 'shield': {
      const amount = amountOf(ctx, caster, e.amount);
      for (const u of affected(ctx, caster, target, e.area, 'ally')) ctx.addShield(u, amount, e.ticks);
      return;
    }
    case 'stun': {
      const ticks = byStar(e.ticks, caster.star);
      for (const u of affected(ctx, caster, target, e.area, 'enemy')) ctx.applyStun(u, ticks, 'stun');
      return;
    }
    case 'buff': {
      const amount = amountOf(ctx, caster, e.amount);
      for (const u of affected(ctx, caster, target, e.area, 'ally')) addBuff(u, e.stat, amount, e.ticks, ctx.t);
      return;
    }
    case 'leap': {
      if (e.to === 'farthestEnemy') {
        const far = farthestEnemy(ctx.units, caster);
        if (far !== null) leapTo(ctx, caster, far.hex);
      } else if (target !== null && target !== caster) {
        leapTo(ctx, caster, behind(caster, target));
      }
      return;
    }
    case 'chain': {
      if (target === null || !target.alive || target.side === caster.side) return;
      chain(ctx, caster, target, amountOf(ctx, caster, e.amount), e);
      return;
    }
    case 'summon': {
      const count = byStar(e.count, caster.star);
      const powerBp = summonStageScalingBp(ctx.stage);
      for (let i = 0; i < count; i++) ctx.summon(caster.side, e.unitId, caster.hex, powerBp);
      return;
    }
    case 'mana': {
      const amount = byStar(e.amount, caster.star);
      for (const u of affected(ctx, caster, target, e.area, 'ally')) ctx.gainMana(u, amount);
      return;
    }
  }
}

/**
 * Casts the caster's skill (R15): emit `cast` (keyed by unitId, R14), mana to 0, cast lock and busy until
 * t + CAST_LOCK_TICKS (neither is ever shortened), then resolve the target once and the effects in order,
 * then the `afterCast` hooks. The lock comes first, so a `mana` effect never refills the caster.
 */
export function castSkill(ctx: EngineCtx, caster: BattleUnit): void {
  const skill = unitDef(ctx.db, caster.unitId).skill;
  ctx.emit({ k: 'cast', id: caster.id, skill: caster.unitId });
  setMana(ctx, caster, 0);
  caster.castLockUntil = Math.max(caster.castLockUntil, ctx.t + CAST_LOCK_TICKS);
  caster.busyUntil = Math.max(caster.busyUntil, ctx.t + CAST_LOCK_TICKS);
  const target = skillTarget(ctx, caster, skill.target);
  for (const e of skill.effects) applyEffect(ctx, caster, target, e);
  for (const h of ctx.hooks) h.afterCast?.(ctx, caster);
}
