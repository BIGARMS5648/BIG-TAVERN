// Tunable rules values. All numbers are integers; percentages are basis points.
import { BP } from './core/math';

// Battle timing and combat
export const TICKS_PER_SECOND = 20;
export const BATTLE_TICKS = 600;
export const OVERTIME_TICKS = 300;
export const OVERTIME_AMP_BP_PER_SECOND = 2000;
export const MOVE_TICKS_PER_HEX = 10;
export const MELEE_WINDUP_TICKS = 4;
export const PROJECTILE_TICKS_PER_HEX = 2;
export const CAST_LOCK_TICKS = 10;
/** Skill ap scaling: amount = base x ap / AP_SCALE_BASE, so ap 100 casts the base amount. */
export const AP_SCALE_BASE = 100;
/** A unit with no free path toward its target waits this long before trying again. */
export const MOVE_BLOCKED_WAIT_TICKS = 5;
export const MIN_ATTACK_INTERVAL_TICKS = 4;
export const ATTACK_INTERVAL_NUMERATOR = 20000;
export const MANA_PER_ATTACK = 10;
export const MANA_FROM_DAMAGE_BP = 500;
export const MANA_FROM_DAMAGE_CAP = 10;
/** Mitigation: floor(raw x BASE / (BASE + armor or mr)). */
export const MITIGATION_BASE = 100;
export const DEFAULT_CRIT_BP = 2500;
export const DEFAULT_CRIT_DMG_BP = 14000;
export const STAR_MULT_BP: readonly number[] = [10000, 18000, 32400];
export const SUMMON_STAGE_SCALING_BP = 1500;
export const SUMMON_SCALING_BASE_STAGE = 2;

/**
 * powerBp for a summon at this stage (R18): BP + SUMMON_STAGE_SCALING_BP x max(0, stage - base stage).
 * Every summon (skills and traits) passes this to ctx.summon, so a summon's strength never depends on
 * what created it.
 */
export function summonStageScalingBp(stage: number): number {
  return BP + SUMMON_STAGE_SCALING_BP * Math.max(0, stage - SUMMON_SCALING_BASE_STAGE);
}

// Player, board and shop
export const START_HP = 100;
export const START_GOLD = 0;
export const START_LEVEL = 1;
export const BENCH_SLOTS = 9;
export const SHOP_SLOTS = 5;
export const INVENTORY_LOOT_CAP = 10;
/** Gold paid for each loot item that does not fit under INVENTORY_LOOT_CAP. */
export const LOOT_OVERFLOW_GOLD = 2;
export const MAX_ITEMS_PER_UNIT = 3;
export const BOARD_ROWS = 4;
export const BOARD_COLS = 7;
/** Column order within a board row for auto-fill and bot placement: the centre first, then outward. */
export const FILL_COLS: readonly number[] = [3, 2, 4, 1, 5, 0, 6];
export const BATTLE_ROWS = 8;
export const BATTLE_COLS = 7;
export const REFRESH_COST = 2;
export const XP_COST = 4;
export const XP_PER_BUY = 4;
export const AUTO_XP = 2;
export const MAX_LEVEL = 10;
export const XP_TO_NEXT: readonly number[] = [2, 2, 6, 10, 20, 36, 56, 80, 100];
export const POOL_COPIES: readonly number[] = [24, 18, 15, 11, 8];
/** Indexed [level - 1][cost - 1]. */
export const SHOP_ODDS_BP: readonly (readonly number[])[] = [
  [10000, 0, 0, 0, 0],
  [10000, 0, 0, 0, 0],
  [7500, 2500, 0, 0, 0],
  [5500, 3000, 1500, 0, 0],
  [4500, 3300, 2000, 200, 0],
  [3000, 4000, 2500, 500, 0],
  [1900, 3000, 3500, 1500, 100],
  [1500, 2000, 3500, 2500, 500],
  [1000, 1500, 3000, 3000, 1500],
  [500, 1000, 2000, 4000, 2500],
];

// Economy
export const INTEREST_CAP = 5;
export const INTEREST_STEP = 10;
export const WIN_BONUS = 1;

/** Gold at the start of prep for the given stage and round. */
export function BASE_INCOME(stage: number, round: number): number {
  if (stage >= 2) return 5;
  if (round <= 1) return 0;
  return round === 4 ? 3 : 2;
}

/** Streak bonus by absolute streak length (stage 2 onward). */
export function streakBonus(streak: number): number {
  const s = Math.abs(streak);
  if (s <= 1) return 0;
  if (s <= 3) return 1;
  if (s === 4) return 2;
  return 3;
}

export function sellValue(cost: number, star: 1 | 2 | 3): number {
  if (star === 1) return cost;
  const penalty = cost > 1 ? 1 : 0;
  return star === 2 ? cost * 3 - penalty : cost * 9 - penalty;
}

// Damage and schedule
const STAGE_DAMAGE_TABLE: Readonly<Record<number, number>> = { 2: 2, 3: 5, 4: 8, 5: 10, 6: 12 };
export const STAGE_DAMAGE_LATE = 15;

export function STAGE_DAMAGE(stage: number): number {
  if (stage >= 7) return STAGE_DAMAGE_LATE;
  return STAGE_DAMAGE_TABLE[stage] ?? 0;
}

export const STAGE1_ROUNDS = 4;
export const STAGE_ROUNDS = 7;
export const CREEP_ROUND = 7;
export const SAFETY_CAP_STAGE = 10;

// PvP pairing
/** Shuffles tried per round to find a pairing that repeats no recent meeting. */
export const PAIRING_ATTEMPTS = 50;
/** Opponents (rounds) a player remembers for pairing. */
export const RECENT_OPPONENTS_WINDOW = 2;

// Creep loot (per player, independent of the result)
export const CREEP_LOOT_STAGE1: readonly { components: number; gold: number }[] = [
  { components: 1, gold: 0 }, // 1-2
  { components: 1, gold: 2 }, // 1-3
  { components: 1, gold: 3 }, // 1-4
];
export const CREEP_LOOT_LATE_COMPONENTS = 2;
export const CREEP_LOOT_MID_GOLD = 3; // stages 2-3
export const CREEP_LOOT_LATE_GOLD = 5; // stage 4 and later
export const CREEP_LOOT_LATE_STAGE = 4;
