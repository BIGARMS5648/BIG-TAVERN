// Battle types only. Every number in battle state is an integer; state is plain JSON.
import type { ContentDb } from '../content/types';
import type { Hex } from '../core/hex';
import type { Rng } from '../core/rng';
import type { Stats } from './stats';

export type Side = 0 | 1;
export type Star = 1 | 2 | 3;
export type DamageType = 'physical' | 'magic' | 'true';
export type BuffStat = 'ad' | 'asBp' | 'armor' | 'mr' | 'ap';
export type StunKind = 'stun' | 'frozen';
export type Outcome = 'side0' | 'side1' | 'draw';

// ---------------------------------------------------------------- input

export type PlacedUnit = { iid: number; unitId: string; star: Star; items: string[]; local: Hex };
/** `gearParts` feeds the gearworks masterwork (Task 10); it is carried on the ctx. */
export type BattleSideInput = { units: PlacedUnit[]; gearParts: number };
export type BattleInput = { seed: number; stage: number; sides: [BattleSideInput, BattleSideInput] };

// ---------------------------------------------------------------- state

/** Active while `until > t`. */
export type Shield = { amount: number; until: number };
/** Active while `until > t`; derived stats read buffs live. */
export type Buff = { stat: BuffStat; amount: number; until: number };

export type Statuses = {
  /** Stunned while `t < stunUntil`. */
  stunUntil: number;
  /** Frozen while `t < frozenUntil`. */
  frozenUntil: number;
  /** Frost stacks (frostfang, Task 10). */
  frost: number;
  /** Heals are cut by `healReduceBp` while `t < healReduceUntil`. */
  healReduceBp: number;
  healReduceUntil: number;
  /** Immune to stun and frozen while `t < ccImmuneUntil`. */
  ccImmuneUntil: number;
};

export type BattleUnit = {
  /** Index into `ctx.units`. */
  id: number;
  /** Instance id from the match; null for summons. */
  iid: number | null;
  unitId: string;
  side: Side;
  star: Star;
  /** Battle coordinates. Occupancy is derived from the hexes of living units. */
  hex: Hex;
  /** May drop to 0 or below; the unit then dies at the next death phase. */
  hp: number;
  maxHp: number;
  /** 0..stats.maxMana. */
  mana: number;
  /** Base stats (star + items). Buffs are separate; read them through `ctx.stat`. */
  stats: Stats;
  targetId: number | null;
  /** The unit may start its next basic attack at `t >= nextAttackTick`. */
  nextAttackTick: number;
  /** The unit takes no action while `t < busyUntil` (moving, casting, waiting for a path). */
  busyUntil: number;
  /** No mana gain while `t < castLockUntil`. */
  castLockUntil: number;
  /** Basic attacks started (incremented when the `attack` event is emitted). */
  attackCount: number;
  /** Extra attack speed set by hooks (R1); added to stats.asBp and asBp buffs. */
  asBonusBp: number;
  statuses: Statuses;
  /** Kept sorted by `until`, soonest first. */
  shields: Shield[];
  buffs: Buff[];
  summoned: boolean;
  /** Stays true until the death phase, even at hp <= 0. */
  alive: boolean;
  /** Source id of the first hit that took hp to 0 or below (R4/R9 bookkeeping). */
  killerId: number | null;
};

// ---------------------------------------------------------------- events

export type BattleEvent =
  | { k: 'spawn'; t: number; id: number; iid: number | null; unitId: string; side: Side; hex: Hex; summoned: boolean }
  | { k: 'move'; t: number; id: number; to: Hex; ticks: number }
  | { k: 'leap'; t: number; id: number; to: Hex }
  | { k: 'attack'; t: number; id: number; target: number; hitAt: number }
  /** `id` took the damage from `src`; `amount` = absorbed + hp actually removed (no overkill, R10). */
  | { k: 'damage'; t: number; id: number; src: number; amount: number; dmg: DamageType; crit: boolean; absorbed: number }
  | { k: 'heal'; t: number; id: number; src: number; amount: number }
  | { k: 'shield'; t: number; id: number; amount: number; until: number }
  | { k: 'mana'; t: number; id: number; value: number }
  /** `skill` is the caster's unitId: a stable key, so display-text edits never change battle hashes (R14). */
  | { k: 'cast'; t: number; id: number; skill: string }
  /**
   * stun / frozen: `value` = the ticks asked for, `until` = the end tick. frost (Task 10): `value` = the
   * target's frost stacks after the change, `until` = 0 (stacks never expire). shatter: `value` = the hp it
   * removed, `until` = 0.
   */
  | { k: 'status'; t: number; id: number; status: 'stun' | 'frozen' | 'frost' | 'shatter'; value: number; until: number }
  | { k: 'death'; t: number; id: number; killer: number | null }
  | { k: 'trait'; t: number; side: Side; trait: string; detail: string }
  | { k: 'end'; t: number; outcome: Outcome };

type WithoutT<E> = E extends unknown ? Omit<E, 't'> : never;
/** An event as passed to `ctx.emit`, which stamps it with the current tick. */
export type BattleEventBody = WithoutT<BattleEvent>;

// ---------------------------------------------------------------- result

export type Survivor = { iid: number | null; unitId: string; star: Star; summoned: boolean };
/** Trait id -> reached breakpoint index (0-based). Unreached traits are omitted. */
export type TraitLevels = Record<string, number>;

export type BattleResult = {
  outcome: Outcome;
  /** The tick the battle ended on: the end check that decided it, or BATTLE_TICKS + OVERTIME_TICKS for a timeout. */
  ticks: number;
  survivors: [Survivor[], Survivor[]];
  activeTraits: [TraitLevels, TraitLevels];
  /** Fnv32 over every emitted event, in order, whether or not they are recorded. */
  hash: string;
  events?: BattleEvent[];
};

// ---------------------------------------------------------------- hooks

export type AttackInfo = {
  readonly attacker: BattleUnit;
  readonly target: BattleUnit;
  /** Raw damage before mitigation: ad (with buffs), or mulBp(ad, critDmgBp) on a crit. */
  raw: number;
  crit: boolean;
  /** Added to the hit as `mulBp(raw, BP + bonusBp)` after every modifyBasicAttack hook. */
  bonusBp: number;
  isCounter: boolean;
};

export type DamageOpts = { isBasic?: boolean; crit?: boolean };

/**
 * Who reacts to the basic hit that queues a reaction (R25): 'target' = the hit's target answering it (a duelist's
 * counter, a reflect); 'attacker' = the attacker's follow-up (the extra everyThirdDouble hit).
 */
export type ReactionRole = 'target' | 'attacker';

/**
 * Trait and item behaviour. Every hook point except `preBattle` calls the active hook list in order:
 * side 0 traits (sorted ids), side 1 traits (sorted ids), then items (unit id order, slot order).
 */
export type BattleHooks = {
  /**
   * Positional setup (R21c, R22a): summons and leaps. Once, after the spawn events and before any battleStart
   * hook. One chance(5000) draw from the side-order stream picks the side whose preBattle hooks all run first;
   * within a side: its traits (sorted ids), then its holders' items (unit id order, slot order).
   */
  preBattle?(ctx: BattleCtx): void;
  /** Once, after every preBattle hook, before tick 0, so it sees the final layout and the summons. */
  battleStart?(ctx: BattleCtx): void;
  /** Every tick, after scheduled callbacks and deaths, before units act. */
  tick?(ctx: BattleCtx): void;
  /** When a basic hit lands, after the crit roll and before damage. May change raw, crit and bonusBp. */
  modifyBasicAttack?(ctx: BattleCtx, atk: AttackInfo): void;
  /** After a basic hit's damage; `dealt` is what dealDamage returned (absorbed + hp removed, no overkill). */
  afterBasicHit?(ctx: BattleCtx, atk: AttackInfo, dealt: number): void;
  /** After any damage; `dealt` as dealDamage returns it; `opts` holds the isBasic / crit flags passed to it. */
  afterDamage?(ctx: BattleCtx, target: BattleUnit, src: BattleUnit, dealt: number, dmg: DamageType, opts: Required<DamageOpts>): void;
  /**
   * After a cast has resolved (R15): `cast` event, mana 0, cast lock and busy until t + CAST_LOCK_TICKS,
   * every skill effect, then this. gainMana is blocked here (the caster is cast-locked).
   */
  afterCast?(ctx: BattleCtx, caster: BattleUnit): void;
  /** In the death phase, after every unit dying in that phase is marked dead. */
  onDeath?(ctx: BattleCtx, dead: BattleUnit, killer: BattleUnit | null): void;
};

export type TraitHookFactory = (level: number, side: Side) => BattleHooks;
export type ItemHookFactory = (holder: BattleUnit) => BattleHooks;

// ---------------------------------------------------------------- ctx

export interface BattleCtx {
  readonly db: ContentDb;
  /** Current tick. */
  readonly t: number;
  /** Indexed by unit id; includes dead units and summons. Add units only through `summon`. */
  readonly units: readonly BattleUnit[];
  readonly rng: Rng;
  readonly stage: number;
  /** Reached trait levels per side (the values of BattleResult.activeTraits). */
  readonly traits: readonly [Readonly<TraitLevels>, Readonly<TraitLevels>];
  /** BattleSideInput.gearParts per side. */
  readonly gearParts: readonly [number, number];

  /**
   * Stamps the event with the current tick, feeds it to the hash and records it if asked.
   * Pass fresh objects for nested values (copy a unit's hex): a recorded event keeps them by reference.
   */
  emit(e: BattleEventBody): void;
  /**
   * Runs `fn` in the scheduled-callback phase of tick `atTick`, FIFO among callbacks for that tick.
   * A tick that has already had its callback phase is moved to the next tick. Ticks past the end never run.
   */
  schedule(atTick: number, fn: () => void): void;
  /**
   * Mitigation -> overtime amp -> shields -> hp. Returns the amount dealt: shield-absorbed + hp actually
   * removed, never overkill (R10). hp may still drop below 0. Returns 0 if the target is dead.
   */
  dealDamage(src: BattleUnit, target: BattleUnit, raw: number, dmg: DamageType, opts?: DamageOpts): number;
  /** Returns the hp restored (heal reduction applied, capped at maxHp). Dying or dead units are not healed. Every heal goes through here. */
  heal(src: BattleUnit, target: BattleUnit, amount: number): number;
  addShield(target: BattleUnit, amount: number, ticks: number): void;
  /** Returns false if the target is dead or CC-immune. Never shortens a longer stun or freeze. */
  applyStun(target: BattleUnit, ticks: number, kind: StunKind): boolean;
  /**
   * Star-1 stats, no items, hp and ad x powerBp, at nearestEmptyHex(origin, side). Null if the board is full.
   * Throws unless powerBp is a positive integer (R22h).
   */
  summon(side: Side, unitId: string, origin: Hex, powerBp: number): BattleUnit | null;
  /**
   * BFS from origin (origin itself first) in neighbour order; the first hex no living unit stands on.
   * With side 1 the search runs in side 1's 180-degree-rotated frame (R13); the default is side 0.
   */
  nearestEmptyHex(origin: Hex, side?: Side): Hex | null;
  /** Adds mana, capped at maxMana; nothing while dead or cast-locked. */
  gainMana(unit: BattleUnit, amount: number): void;
  /**
   * Resolves one basic hit now: crit roll, modifyBasicAttack, damage, afterBasicHit. Returns the damage dealt.
   * A hook may call it only from inside a queued reaction (see queueReaction), never inline in a hook point such
   * as afterBasicHit: an inline nested hit would push its reaction group before the enclosing hit's own and
   * bring back a side-dependent order. It draws from the rng (crit), so it is no "item draws no rng" case.
   */
  basicHit(attacker: BattleUnit, target: BattleUnit, isCounter: boolean): number;
  /**
   * Defers an on-hit reaction such as a duelist's counter (R21a, R25). While a basic hit resolves, `fn` is queued
   * under its `role`. When the hit's afterBasicHit loop ends, its reactions join the queue as one group: its
   * 'target' reactions, then its 'attacker' reactions, FIFO within a role, so the order never depends on which
   * side's hooks ran first. The outermost basicHit then runs the queue in order, so every hook of the triggering
   * hit (either side) resolves before any reaction. A nested basicHit (a reaction's own hit included) never drains
   * early: its group joins the end of the queue. A reaction queued by a running reaction outside any hit joins
   * the end of the queue too. Outside any basic hit, `fn` runs at once.
   */
  queueReaction(role: ReactionRole, fn: () => void): void;
  /** A stat including active buffs. */
  stat(unit: BattleUnit, stat: BuffStat): number;
}
