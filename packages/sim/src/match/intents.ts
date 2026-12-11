// Player intents during the opening and prep.
import type { ContentDb } from '../content/types';
import { MAX_LEVEL, REFRESH_COST, SHOP_SLOTS, XP_COST, XP_PER_BUY, XP_TO_NEXT, sellValue } from '../rules';
import { guestCost, returnCopies, starCopies } from './pool';
import { equip } from './items';
import { rollShop } from './shop';
import type { Intent, IntentError, IntentResult, Loc, MatchState, PlayerState } from './types';
import { acquireUnit, canAcquire, countBoard, isValidLoc, sameLoc, setAt, unitAt } from './units';

function ok(): IntentResult {
  return { ok: true };
}

function fail(error: IntentError): IntentResult {
  return { ok: false, error };
}

/** Adds xp and levels up while it covers XP_TO_NEXT, carrying the rest over; xp is 0 at MAX_LEVEL. */
export function addXp(p: PlayerState, amount: number): void {
  p.xp += amount;
  while (p.level < MAX_LEVEL) {
    const need = XP_TO_NEXT[p.level - 1];
    if (need === undefined) throw new Error(`no XP_TO_NEXT for level ${p.level}`);
    if (p.xp < need) return;
    p.xp -= need;
    p.level += 1;
  }
  p.xp = 0;
}

function buy(s: MatchState, p: PlayerState, slot: number, db: ContentDb): IntentResult {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SHOP_SLOTS) return fail('badLoc');
  const id = p.shop[slot] ?? null;
  if (id === null) return fail('emptySlot');
  const cost = guestCost(db, id);
  if (p.gold < cost) return fail('notEnoughGold');
  if (!canAcquire(p, id)) return fail('benchFull');
  p.gold -= cost;
  p.shop[slot] = null;
  acquireUnit(s, p, id, db);
  return ok();
}

function sell(s: MatchState, p: PlayerState, from: Loc, db: ContentDb): IntentResult {
  if (!isValidLoc(from)) return fail('badLoc');
  const u = unitAt(p, from);
  if (u === null) return fail('emptySlot');
  p.gold += sellValue(guestCost(db, u.unitId), u.star);
  returnCopies(s, u.unitId, starCopies(u.star));
  p.items.push(...u.items);
  setAt(p, from, null);
  return ok();
}

function move(p: PlayerState, from: Loc, to: Loc): IntentResult {
  if (!isValidLoc(from) || !isValidLoc(to)) return fail('badLoc');
  if (sameLoc(from, to)) return ok();
  const a = unitAt(p, from);
  if (a === null) return fail('emptySlot');
  const b = unitAt(p, to);
  // Only a bench unit onto an empty hex adds to the board; swaps never change the count.
  if (from.zone === 'bench' && to.zone === 'board' && b === null && countBoard(p) >= p.level) return fail('boardFull');
  setAt(p, to, a);
  setAt(p, from, b);
  return ok();
}

function refresh(s: MatchState, seat: number, p: PlayerState, db: ContentDb): IntentResult {
  if (p.gold < REFRESH_COST) return fail('notEnoughGold');
  p.gold -= REFRESH_COST;
  rollShop(s, seat, db);
  return ok();
}

function buyXp(p: PlayerState): IntentResult {
  if (p.level >= MAX_LEVEL) return fail('maxLevel');
  if (p.gold < XP_COST) return fail('notEnoughGold');
  p.gold -= XP_COST;
  addXp(p, XP_PER_BUY);
  return ok();
}

function pickOpening(s: MatchState, p: PlayerState, index: number, db: ContentDb): IntentResult {
  const offer = p.opening;
  if (offer === null || !Number.isInteger(index) || index < 0 || index >= offer.length) return fail('badLoc');
  const id = offer[index] as string;
  if (!canAcquire(p, id)) return fail('benchFull');
  offer.forEach((other, i) => {
    if (i !== index) returnCopies(s, other, 1);
  });
  p.opening = null;
  acquireUnit(s, p, id, db);
  return ok();
}

function phaseAllows(s: MatchState, intent: Intent): boolean {
  if (s.phase === 'opening') return intent.kind === 'pickOpening';
  if (s.phase === 'prep') return intent.kind !== 'pickOpening';
  return false;
}

/**
 * Applies one player intent. Checks run in order: phase ('opening' takes only pickOpening, 'prep'
 * everything else, 'battle' and 'ended' nothing), then alive, then the intent's own checks.
 * A rejected intent changes nothing.
 */
export function applyIntent(s: MatchState, seat: number, intent: Intent, db: ContentDb): IntentResult {
  const p = s.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  if (!phaseAllows(s, intent)) return fail('wrongPhase');
  if (!p.alive) return fail('notAlive');
  switch (intent.kind) {
    case 'buy':
      return buy(s, p, intent.slot, db);
    case 'sell':
      return sell(s, p, intent.from, db);
    case 'move':
      return move(p, intent.from, intent.to);
    case 'refresh':
      return refresh(s, seat, p, db);
    case 'buyXp':
      return buyXp(p);
    case 'lock':
      if (typeof intent.locked !== 'boolean') throw new Error('lock: locked must be a boolean');
      p.locked = intent.locked;
      return ok();
    case 'equip':
      return equip(p, intent.item, intent.to, db);
    case 'pickOpening':
      return pickOpening(s, p, intent.index, db);
    default:
      throw new Error(`unknown intent kind ${(intent as { kind: string }).kind}`);
  }
}
