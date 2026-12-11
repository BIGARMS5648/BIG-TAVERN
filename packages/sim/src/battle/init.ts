import type { ContentDb, UnitDef } from '../content/types';
import { COLS, SIDE_ROWS, hexKey, toBattle, type Hex } from '../core/hex';
import { clamp, mulBp } from '../core/math';
import { deriveStats, type Stats } from './stats';
import { itemHooks, traitHooks } from './traits';
import type { BattleHooks, BattleInput, BattleUnit, Side, Star, TraitLevels } from './types';

const SIDES: readonly Side[] = [0, 1];

/** The unit's definition; throws on an unknown id. */
export function unitDef(db: ContentDb, unitId: string): UnitDef {
  const def = Object.hasOwn(db.units, unitId) ? db.units[unitId] : undefined;
  if (def === undefined) throw new Error(`battle: unknown unit id "${unitId}"`);
  return def;
}

export function makeUnit(
  id: number,
  iid: number | null,
  unitId: string,
  side: Side,
  star: Star,
  stats: Stats,
  hex: Hex,
  summoned: boolean,
): BattleUnit {
  return {
    id,
    iid,
    unitId,
    side,
    star,
    hex: { row: hex.row, col: hex.col },
    hp: stats.hp,
    maxHp: stats.hp,
    mana: clamp(stats.startMana, 0, stats.maxMana),
    stats,
    targetId: null,
    nextAttackTick: 0,
    busyUntil: 0,
    castLockUntil: 0,
    attackCount: 0,
    asBonusBp: 0,
    statuses: { stunUntil: 0, frozenUntil: 0, frost: 0, healReduceBp: 0, healReduceUntil: 0, ccImmuneUntil: 0 },
    shields: [],
    buffs: [],
    summoned,
    alive: true,
    killerId: null,
  };
}

/** Star-1 stats with no items, hp and ad multiplied by powerBp. */
export function summonStats(db: ContentDb, unitId: string, powerBp: number): Stats {
  const stats = deriveStats(unitDef(db, unitId), 1, [], db);
  stats.hp = mulBp(stats.hp, powerBp);
  stats.ad = mulBp(stats.ad, powerBp);
  return stats;
}

/**
 * Builds the starting units. Ids: side 0 sorted by local (row, col) get 0..n-1, side 1 continues.
 * Also returns each unit's item list (indexed by id) for the item hooks.
 */
export function buildUnits(input: BattleInput, db: ContentDb): { units: BattleUnit[]; items: string[][] } {
  const units: BattleUnit[] = [];
  const items: string[][] = [];
  for (const side of SIDES) {
    const placed = [...input.sides[side].units].sort(
      (a, b) => a.local.row - b.local.row || a.local.col - b.local.col,
    );
    const taken = new Array<boolean>(SIDE_ROWS * COLS).fill(false);
    for (const p of placed) {
      const { row, col } = p.local;
      if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= SIDE_ROWS || col < 0 || col >= COLS) {
        throw new Error(`battle: side ${side} unit ${p.iid} local hex (${row}, ${col}) is off the board`);
      }
      if (taken[hexKey(p.local)] === true) {
        throw new Error(`battle: side ${side} has two units on local hex (${row}, ${col})`);
      }
      taken[hexKey(p.local)] = true;
      if (p.star !== 1 && p.star !== 2 && p.star !== 3) {
        throw new Error(`battle: side ${side} unit ${p.iid} has star ${String(p.star)}`);
      }
      const stats = deriveStats(unitDef(db, p.unitId), p.star, p.items, db);
      units.push(makeUnit(units.length, p.iid, p.unitId, side, p.star, stats, toBattle(side, p.local), false));
      items.push([...p.items]);
    }
  }
  return { units, items };
}

/** Sorted, de-duplicated copy. */
function uniqueSorted(xs: readonly string[]): string[] {
  const s = [...xs].sort();
  return s.filter((x, i) => i === 0 || s[i - 1] !== x);
}

/**
 * Per side: each trait counts the distinct unitIds of non-summoned units that carry it.
 * The value is the highest reached breakpoint index; unreached traits are omitted.
 */
export function countTraits(units: readonly BattleUnit[], db: ContentDb): [TraitLevels, TraitLevels] {
  const out: [TraitLevels, TraitLevels] = [{}, {}];
  for (const side of SIDES) {
    const ids = uniqueSorted(units.filter((u) => u.side === side && !u.summoned).map((u) => u.unitId));
    const carried = ids.flatMap((id) => uniqueSorted(unitDef(db, id).traits));
    carried.sort();
    for (const trait of uniqueSorted(carried)) {
      const def = Object.hasOwn(db.traits, trait) ? db.traits[trait] : undefined;
      if (def === undefined) continue;
      const count = carried.filter((x) => x === trait).length;
      let level = -1;
      def.breakpoints.forEach((bp, i) => {
        if (count >= bp) level = i;
      });
      if (level >= 0) out[side][trait] = level;
    }
  }
  return out;
}

/** The active hooks: `all` in the order of every hook point but preBattle, `bySide` for preBattle (R22a). */
export type HookLists = { all: BattleHooks[]; bySide: [BattleHooks[], BattleHooks[]] };

/**
 * The active hook list (R8): side 0 traits in sorted id order, then side 1, for implemented traits
 * with a reached breakpoint; then item hooks for units in id order, item slots in order, one
 * instance per copy. `bySide[s]` holds the same instances of side s: its traits, then its holders' items.
 */
export function buildHooks(
  units: readonly BattleUnit[],
  items: readonly (readonly string[])[],
  traits: readonly [TraitLevels, TraitLevels],
  db: ContentDb,
): HookLists {
  const out: HookLists = { all: [], bySide: [[], []] };
  for (const side of SIDES) {
    const levels = traits[side];
    for (const trait of Object.keys(levels).sort()) {
      const def = db.traits[trait];
      const level = levels[trait];
      if (def?.implemented !== true || level === undefined) continue; // not implemented (yet): the trait is inert
      const factory = Object.hasOwn(traitHooks, trait) ? traitHooks[trait] : undefined;
      if (factory === undefined) throw new Error(`battle: trait "${trait}" is implemented in the content but has no hook`);
      const h = factory(level, side);
      out.all.push(h);
      out.bySide[side].push(h);
    }
  }
  for (const u of units) {
    for (const itemId of items[u.id] ?? []) {
      const effect = db.items[itemId]?.effect ?? null;
      if (effect === null) continue;
      const factory = Object.hasOwn(itemHooks, effect) ? itemHooks[effect] : undefined;
      if (factory === undefined) throw new Error(`battle: item "${itemId}" has effect "${effect}" but no hook`);
      const h = factory(u);
      out.all.push(h);
      out.bySide[u.side].push(h);
    }
  }
  return out;
}
