// Shop rolls.
import type { ContentDb } from '../content/types';
import { rngFrom, type Rng } from '../core/rng';
import { SHOP_ODDS_BP, SHOP_SLOTS } from '../rules';
import { copiesLeft, drawGuest, returnCopies } from './pool';
import type { MatchState, PlayerState } from './types';

/**
 * Picks a cost by the level's SHOP_ODDS_BP, restricted to costs with copies left (renormalized by
 * drawing int(sum of those odds)). Null, with no draw, when no cost with odds has copies left.
 */
function rollCost(s: MatchState, level: number, rng: Rng, db: ContentDb): number | null {
  const odds = SHOP_ODDS_BP[level - 1];
  if (odds === undefined) throw new Error(`no shop odds for level ${level}`);
  const weights = odds.map((bp, i) => (copiesLeft(s, db.guestsByCost[i] ?? []) > 0 ? bp : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  let r = rng.int(total);
  for (const [i, w] of weights.entries()) {
    if (r < w) return i + 1;
    r -= w;
  }
  throw new Error('rollCost: weighted pick out of range');
}

function rollSlot(s: MatchState, p: PlayerState, rng: Rng, db: ContentDb): string | null {
  const cost = rollCost(s, p.level, rng, db);
  return cost === null ? null : drawGuest(s, rng, db.guestsByCost[cost - 1] ?? []);
}

/**
 * Returns the seat's old shop offers to the pool, then rolls SHOP_SLOTS new ones from the match rng.
 * With `respectLock` and a locked shop it does nothing (round flow's free roll at prep start).
 */
export function rollShop(s: MatchState, seat: number, db: ContentDb, opts: { respectLock?: boolean } = {}): void {
  const p = s.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  if (opts.respectLock === true && p.locked) return;
  for (const id of p.shop) if (id !== null) returnCopies(s, id, 1);
  const rng = rngFrom(s.rng);
  const shop: (string | null)[] = [];
  for (let i = 0; i < SHOP_SLOTS; i++) shop.push(rollSlot(s, p, rng, db));
  p.shop = shop;
}
