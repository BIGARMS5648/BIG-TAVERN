// Item inventory: equipping, recipes and loot.
import type { ContentDb } from '../content/types';
import { recipeKey } from '../content/db';
import { INVENTORY_LOOT_CAP, LOOT_OVERFLOW_GOLD, MAX_ITEMS_PER_UNIT } from '../rules';
import type { IntentError, IntentResult, Loc, PlayerState, UnitInstance } from './types';
import { isValidLoc, unitAt } from './units';

function isComponent(db: ContentDb, id: string): boolean {
  const def = db.items[id];
  if (def === undefined) throw new Error(`unknown item ${id}`);
  return def.kind === 'component';
}

/**
 * The one placement routine for equip and merges. A component onto a unit holding a lone component
 * combines through db.recipe into that component's slot (so it works at full slots); a pair without a
 * recipe is refused. Anything else takes a new slot, up to MAX_ITEMS_PER_UNIT. A unit never holds two
 * lone components. Returns the refusal, or null once placed; the unit changes only on success.
 */
export function addItem(u: UnitInstance, itemId: string, db: ContentDb): 'itemSlotsFull' | 'noRecipe' | null {
  if (isComponent(db, itemId)) {
    const at = u.items.findIndex((id) => isComponent(db, id));
    if (at >= 0) {
      const key = recipeKey(u.items[at] as string, itemId);
      if (!Object.hasOwn(db.recipe, key)) return 'noRecipe';
      u.items[at] = db.recipe[key] as string;
      return null;
    }
  }
  if (u.items.length >= MAX_ITEMS_PER_UNIT) return 'itemSlotsFull';
  u.items.push(itemId);
  return null;
}

/** Moves the inventory item at index `item` onto the unit at `to`. A rejected equip changes nothing. */
export function equip(p: PlayerState, item: number, to: Loc, db: ContentDb): IntentResult {
  const id = Number.isInteger(item) ? p.items[item] : undefined;
  if (id === undefined || !Object.hasOwn(db.items, id)) return { ok: false, error: 'noSuchItem' };
  if (!isValidLoc(to)) return { ok: false, error: 'badLoc' };
  const u = unitAt(p, to);
  if (u === null) return { ok: false, error: 'emptySlot' };
  const error: IntentError | null = addItem(u, id, db);
  if (error !== null) return { ok: false, error };
  p.items.splice(item, 1);
  return { ok: true };
}

/** Gold first, then the items in order: each fits while the inventory is under the cap, else pays gold. */
export function addLoot(p: PlayerState, itemIds: string[], gold: number, db: ContentDb): void {
  for (const id of itemIds) if (!Object.hasOwn(db.items, id)) throw new Error(`unknown item ${id}`);
  p.gold += gold;
  for (const id of itemIds) {
    if (p.items.length < INVENTORY_LOOT_CAP) p.items.push(id);
    else p.gold += LOOT_OVERFLOW_GOLD;
  }
}
