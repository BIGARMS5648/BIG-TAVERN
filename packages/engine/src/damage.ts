import { HERO_HEALTH } from './create';
import { findMinion, heroEntity, heroOwner } from './targets';
import type { CardDb, CardDef, EntityId, GameEvent, GameState, Keyword, MinionState } from './types';

/** Tipsy (취기): a minion below its max health gets its whileDamaged bonuses. Derived, never stored. */
function tipsy(m: MinionState, db: CardDb): CardDef['whileDamaged'] {
  return m.hp < m.maxHp ? db.card(m.cardId).whileDamaged : undefined;
}

/** A minion's current attack, including the whileDamaged bonus. */
export function attackOf(m: MinionState, db: CardDb): number {
  return m.atk + m.tempAtk + (tipsy(m, db)?.atk ?? 0);
}

/** Whether a minion has a keyword, its own or from whileDamaged. Every keyword read goes through here. */
export function hasKeyword(_s: GameState, m: MinionState, k: Keyword, db: CardDb): boolean {
  return m.keywords.includes(k) || (tipsy(m, db)?.keywords?.includes(k) ?? false);
}

function removeKeyword(m: MinionState, k: Keyword): void {
  m.keywords = m.keywords.filter((x) => x !== k);
}

/**
 * Deal n damage to a hero or minion. Returns the damage actually dealt (0 when nothing happened
 * or a shield absorbed it). Applies shield, armor, poison, lifesteal and the source losing stealth.
 */
export function dealDamage(
  s: GameState, target: EntityId, n: number, source: EntityId | null, events: GameEvent[], db: CardDb,
): number {
  if (n <= 0) return 0;
  const src = source === null ? undefined : findMinion(s, source);
  const hero = heroOwner(target);
  let dealt = 0;
  if (hero !== null) {
    const pl = s.players[hero];
    const absorbed = Math.min(pl.armor, n);
    pl.armor -= absorbed;
    pl.hp -= n - absorbed;
    dealt = n;
    events.push({ e: 'damage', target, n, source });
  } else {
    const m = findMinion(s, target);
    if (!m) return 0;
    if (hasKeyword(s, m, 'shield', db)) {
      removeKeyword(m, 'shield');
      events.push({ e: 'shieldPop', target });
    } else {
      m.hp -= n;
      dealt = n;
      events.push({ e: 'damage', target, n, source });
      if (src && hasKeyword(s, src, 'poison', db)) m.hp = Math.min(m.hp, 0);
    }
  }
  if (src) {
    removeKeyword(src, 'stealth');
    if (dealt > 0 && hasKeyword(s, src, 'lifesteal', db)) heal(s, heroEntity(src.owner), dealt, events);
  }
  return dealt;
}

/** Restore up to n health (never above max; heroes cap at 30). Emits `heal` only when something healed. */
export function heal(s: GameState, target: EntityId, n: number, events: GameEvent[]): number {
  const hero = heroOwner(target);
  let healed: number;
  if (hero !== null) {
    const pl = s.players[hero];
    healed = Math.max(0, Math.min(n, HERO_HEALTH - pl.hp));
    pl.hp += healed;
  } else {
    const m = findMinion(s, target);
    if (!m) return 0;
    healed = Math.max(0, Math.min(n, m.maxHp - m.hp));
    m.hp += healed;
  }
  if (healed > 0) events.push({ e: 'heal', target, n: healed });
  return healed;
}
