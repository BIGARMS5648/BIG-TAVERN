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
  { id: 't-spell-summon', name: 't-spell-summon', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'summon', card: 't-vanilla-1-1', n: 2 }] }] },
  { id: 't-surge', name: 't-surge', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseFriendlyMinion', do: [{ k: 'buff', atk: 3, hp: 0, untilTurnEnd: true }] }] },
  { id: 't-rand', name: 't-rand', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'damage', n: 1, to: 'randomEnemyMinion' }] }] },
  { id: 't-frost', name: 't-frost', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseMinion', do: [{ k: 'freeze' }] }] },
  { id: 't-smite', name: 't-smite', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseMinion', do: [{ k: 'destroy' }] }] },
  { id: 't-grant', name: 't-grant', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseFriendlyMinion', do: [{ k: 'grant', keyword: 'guard' }] }] },
  { id: 't-mend', name: 't-mend', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseMinion', do: [{ k: 'heal', n: 5 }] }] },
  { id: 't-double', name: 't-double', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 5 }, { k: 'damage', n: 5 }] }] },
];

export const FIX_HEROES: HeroDef[] = [
  { id: 't-hero', name: 'Test Hero', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'armor', n: 2 }] } },
];

export const FIX_DB = makeDb(FIX_CARDS, FIX_HEROES);
