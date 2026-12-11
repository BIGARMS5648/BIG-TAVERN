import { makeDb } from '../src/db';
import type { CardDef, HeroDef } from '../src/types';

const minion = (id: string, cost: number, atk: number, hp: number): CardDef => ({
  id, name: id, faction: 'neutral', type: 'minion', rarity: 'common', cost, atk, hp,
});

export const FIX_CARDS: CardDef[] = [
  minion('t-vanilla-1-1', 1, 1, 1),
  minion('t-vanilla-3-3', 3, 3, 3),
  {
    id: 'tok-welcome', name: 'welcome', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, token: true,
    abilities: [{ on: 'cast', do: [{ k: 'tip', n: 1 }] }],
  },
  { id: 't-bolt', name: 'bolt', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', target: 'chooseAny', do: [{ k: 'damage', n: 2 }] }] },
  { id: 't-snipe', name: 'snipe', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 3 }] }] },
  { ...minion('t-healer', 2, 1, 1), abilities: [{ on: 'play', do: [{ k: 'heal', n: 3, to: 'friendlyHero' }] }] },
  { ...minion('t-summoner', 2, 1, 1), abilities: [{ on: 'play', do: [{ k: 'summon', card: 't-vanilla-1-1', n: 2 }] }] },
  { id: 't-drawer', name: 'drawer', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', do: [{ k: 'draw', n: 2 }] }] },
  { ...minion('t-buffer', 1, 1, 1), abilities: [{ on: 'play', target: 'chooseFriendlyMinion', do: [{ k: 'buff', atk: 2, hp: 2 }] }] },
  { id: 't-gift', name: 'gift', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'addToHand', card: 't-vanilla-1-1', n: 3 }] }] },
  { ...minion('t-sneak', 1, 1, 1), keywords: ['stealth'] },
];

export const FIX_HEROES: HeroDef[] = [
  { id: 't-hero', name: 'Test Hero', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'armor', n: 2 }] } },
];

export const FIX_DB = makeDb(FIX_CARDS, FIX_HEROES);
