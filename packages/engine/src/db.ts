import type { CardDb, CardDef, HeroDef } from './types';

export const HIDDEN_CARD = 'sys-hidden';
export const HIDDEN_TRAP = 'sys-hidden-trap';
export const WELCOME_DRINK = 'tok-welcome';

const SYSTEM_CARDS: CardDef[] = [
  { id: HIDDEN_CARD, name: 'Hidden', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, token: true },
  { id: HIDDEN_TRAP, name: 'Hidden Trap', faction: 'neutral', type: 'trap', rarity: 'common', cost: 0, token: true },
];

export function makeDb(cards: CardDef[], heroes: HeroDef[]): CardDb {
  const cardMap = new Map<string, CardDef>();
  for (const c of [...SYSTEM_CARDS, ...cards]) {
    if (cardMap.has(c.id)) throw new Error(`duplicate card id: ${c.id}`);
    cardMap.set(c.id, c);
  }
  const heroMap = new Map<string, HeroDef>();
  for (const h of heroes) {
    if (heroMap.has(h.id)) throw new Error(`duplicate hero id: ${h.id}`);
    heroMap.set(h.id, h);
  }
  return {
    card(id) {
      const c = cardMap.get(id);
      if (!c) throw new Error(`unknown card: ${id}`);
      return c;
    },
    hero(id) {
      const h = heroMap.get(id);
      if (!h) throw new Error(`unknown hero: ${id}`);
      return h;
    },
    cards: () => [...cardMap.values()],
    heroes: () => [...heroMap.values()],
  };
}
