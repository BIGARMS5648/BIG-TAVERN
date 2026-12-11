import type { ContentDb } from '../content/types';
import { Fnv32, feedJson } from '../core/hash';
import { createRng, deriveSeed } from '../core/rng';
import {
  BATTLE_TICKS,
  MOVE_BLOCKED_WAIT_TICKS,
  MOVE_TICKS_PER_HEX,
  OVERTIME_TICKS,
} from '../rules';
import {
  addShield,
  basicHit,
  dealDamage,
  gainMana,
  heal,
  queueReaction,
  startAttack,
  type EngineCtx,
} from './combat';
import { buildHooks, buildUnits, countTraits, makeUnit, summonStats } from './init';
import { nearestEmptyHex, stepTowardRange } from './movement';
import { castSkill } from './skills';
import { applyStun, isDisabled, statWithBuffs } from './status';
import { chooseTarget, inRange } from './targeting';
import type { BattleEvent, BattleInput, BattleResult, BattleUnit, Outcome, Side, Survivor } from './types';

/** Ticks 0 .. END_TICK - 1 are played; a battle still undecided after them is a draw at END_TICK. */
const END_TICK = BATTLE_TICKS + OVERTIME_TICKS;

/**
 * Fixed deriveSeed tag of the side-order stream (R11). It is separate from the combat rng, so the
 * per-tick coin flip never shifts crit rolls. Changing it changes every battle hash.
 */
const SIDE_ORDER_SEED_TAG = 0x51de;
/** chance(bp) for side 0 to go first (each tick's actions, and once for the preBattle hooks): a fair coin. */
const SIDE_ORDER_FIRST_BP = 5000;
/** A death phase still finding new deaths after this many passes is a hook bug (R22h): throw, never hang. */
const MAX_DEATH_PASSES = 1000;
const SIDES_0_FIRST: readonly Side[] = [0, 1];
const SIDES_1_FIRST: readonly Side[] = [1, 0];

function act(ctx: EngineCtx, u: BattleUnit): void {
  const t = ctx.t;
  if (isDisabled(u, t) || t < u.busyUntil) return;
  const target = chooseTarget(ctx.units, u);
  if (target === null) return;
  if (u.stats.maxMana > 0 && u.mana >= u.stats.maxMana) {
    castSkill(ctx, u);
    return;
  }
  if (inRange(u, target)) {
    if (t >= u.nextAttackTick) startAttack(ctx, u, target);
    return;
  }
  const step = stepTowardRange(ctx.units, u, target, u.stats.range);
  if (step === null) {
    u.busyUntil = t + MOVE_BLOCKED_WAIT_TICKS;
    return;
  }
  u.hex = step;
  u.busyUntil = t + MOVE_TICKS_PER_HEX;
  ctx.emit({ k: 'move', id: u.id, to: { row: step.row, col: step.col }, ticks: MOVE_TICKS_PER_HEX });
}

/**
 * Repeats death passes until one finds no new deaths (R12), so what follows sees settled state.
 * In each pass every living unit at hp <= 0 is marked dead and gets a `death` event (id order)
 * before any `onDeath` hook runs; units those hooks bring to hp <= 0 die in the next pass.
 * Throws once MAX_DEATH_PASSES passes have all found deaths (R22h).
 */
function deathPhase(ctx: EngineCtx): void {
  for (let pass = 0; ; pass++) {
    const dying = ctx.units.filter((u) => u.alive && u.hp <= 0);
    if (dying.length === 0) return;
    if (pass >= MAX_DEATH_PASSES) {
      throw new Error(`battle: the death phase at tick ${ctx.t} found new deaths in ${MAX_DEATH_PASSES} passes`);
    }
    for (const u of dying) {
      u.alive = false;
      ctx.emit({ k: 'death', id: u.id, killer: u.killerId });
    }
    for (const u of dying) {
      const killer = u.killerId === null ? null : (ctx.units[u.killerId] ?? null);
      for (const h of ctx.hooks) h.onDeath?.(ctx, u, killer);
    }
  }
}

function endCheck(units: readonly BattleUnit[]): Outcome | null {
  let alive0 = false;
  let alive1 = false;
  for (const u of units) {
    if (!u.alive) continue;
    if (u.side === 0) alive0 = true;
    else alive1 = true;
  }
  if (alive0 && alive1) return null;
  if (alive0) return 'side0';
  return alive1 ? 'side1' : 'draw';
}

function run(input: BattleInput, db: ContentDb, record: boolean): { result: BattleResult; units: BattleUnit[] } {
  const { units, items } = buildUnits(input, db);
  const traits = countTraits(units, db);
  const activeTraits: BattleResult['activeTraits'] = [{ ...traits[0] }, { ...traits[1] }];
  const { all: hooks, bySide } = buildHooks(units, items, traits, db);
  // One coin flip for the preBattle hooks, then one per tick, decides which side goes first (R11, R22a);
  // never used for anything else.
  const sideOrder = createRng(deriveSeed(input.seed, SIDE_ORDER_SEED_TAG));
  const hasher = new Fnv32();
  const events: BattleEvent[] = [];
  /** Callbacks by tick, FIFO within a tick. */
  const queue: (Array<() => void> | undefined)[] = [];
  /** The last tick whose callback phase has finished. */
  let callbacksDone = -1;

  const ctx: EngineCtx = {
    db,
    t: 0,
    units,
    rng: createRng(input.seed),
    stage: input.stage,
    traits,
    gearParts: [input.sides[0].gearParts, input.sides[1].gearParts],
    hooks,
    reactions: [],
    hitReactions: null,
    hitDepth: 0,
    emit(e) {
      const full = { t: ctx.t, ...e } as BattleEvent;
      feedJson(hasher, full);
      if (record) events.push(full);
    },
    schedule(atTick, fn) {
      if (!Number.isInteger(atTick)) throw new Error(`battle: schedule tick ${atTick} is not an integer`);
      const at = Math.max(atTick, callbacksDone + 1);
      if (at >= END_TICK) return;
      const q = queue[at];
      if (q === undefined) queue[at] = [fn];
      else q.push(fn);
    },
    dealDamage: (src, target, raw, dmg, opts) => dealDamage(ctx, src, target, raw, dmg, opts),
    heal: (src, target, amount) => heal(ctx, src, target, amount),
    addShield: (target, amount, ticks) => addShield(ctx, target, amount, ticks),
    applyStun: (target, ticks, kind) => applyStun(ctx, target, ticks, kind),
    summon(side, unitId, origin, powerBp) {
      if (!Number.isInteger(powerBp) || powerBp <= 0) {
        throw new Error(`battle: summon "${unitId}" with powerBp ${powerBp}; it must be a positive integer`);
      }
      const stats = summonStats(db, unitId, powerBp);
      const hex = nearestEmptyHex(units, origin, side);
      if (hex === null) return null;
      const u = makeUnit(units.length, null, unitId, side, 1, stats, hex, true);
      units.push(u);
      ctx.emit({ k: 'spawn', id: u.id, iid: null, unitId, side, hex: { row: hex.row, col: hex.col }, summoned: true });
      return u;
    },
    nearestEmptyHex: (origin, side) => nearestEmptyHex(units, origin, side),
    gainMana: (unit, amount) => gainMana(ctx, unit, amount),
    basicHit: (attacker, target, isCounter) => basicHit(ctx, attacker, target, isCounter),
    queueReaction: (role, fn) => queueReaction(ctx, role, fn),
    stat: (unit, stat) => statWithBuffs(unit, stat, ctx.t),
  };

  for (const u of units) {
    ctx.emit({ k: 'spawn', id: u.id, iid: u.iid, unitId: u.unitId, side: u.side, hex: { ...u.hex }, summoned: false });
  }
  // Positional setup (R22a): all of one side's preBattle hooks, then the other's, the first side drawn once.
  const setupFirst: Side = sideOrder.chance(SIDE_ORDER_FIRST_BP) ? 0 : 1;
  for (const side of setupFirst === 0 ? SIDES_0_FIRST : SIDES_1_FIRST) {
    for (const h of bySide[side]) h.preBattle?.(ctx);
  }
  for (const h of hooks) h.battleStart?.(ctx);

  let outcome: Outcome | null = null;
  for (let t = 0; t < END_TICK; t++) {
    ctx.t = t;
    // Units spawned at any point during this tick first act next tick (R9).
    const actors = units.length;
    // 1. scheduled callbacks (callbacks added for this tick while it runs are run too)
    const q = queue[t];
    if (q !== undefined) {
      for (let i = 0; i < q.length; i++) (q[i] as () => void)();
      queue[t] = undefined;
    }
    callbacksDone = t;
    // 2. deaths
    deathPhase(ctx);
    // 3. tick hooks
    for (const h of hooks) h.tick?.(ctx);
    // 4. units act: the side drawn for this tick first, then the other; id order within a side
    const first: Side = sideOrder.chance(SIDE_ORDER_FIRST_BP) ? 0 : 1;
    for (const side of first === 0 ? SIDES_0_FIRST : SIDES_1_FIRST) {
      for (let id = 0; id < actors; id++) {
        const u = units[id];
        if (u !== undefined && u.alive && u.side === side) act(ctx, u);
      }
    }
    // 5. deaths, 6. end check
    deathPhase(ctx);
    outcome = endCheck(units);
    if (outcome !== null) break;
  }
  if (outcome === null) {
    outcome = 'draw';
    ctx.t = END_TICK;
  }
  ctx.emit({ k: 'end', outcome });

  const survivors: [Survivor[], Survivor[]] = [[], []];
  for (const u of units) {
    if (u.alive) survivors[u.side].push({ iid: u.iid, unitId: u.unitId, star: u.star, summoned: u.summoned });
  }
  const result: BattleResult = { outcome, ticks: ctx.t, survivors, activeTraits, hash: hasher.hex() };
  if (record) result.events = events;
  return { result, units };
}

/** Runs one battle. Pure: the same input and db give the same result and hash. */
export function simulateBattle(input: BattleInput, db: ContentDb, opts: { record?: boolean } = {}): BattleResult {
  return run(input, db, opts.record ?? false).result;
}

/** Test-only: the result (events recorded) and the final unit states. Not exported from index.ts. */
export function simulateBattleDebug(input: BattleInput, db: ContentDb): { result: BattleResult; units: BattleUnit[] } {
  return run(input, db, true);
}
