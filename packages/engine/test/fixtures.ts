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
];

export const FIX_HEROES: HeroDef[] = [
  { id: 't-hero', name: 'Test Hero', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'armor', n: 2 }] } },
];

export const FIX_DB = makeDb(FIX_CARDS, FIX_HEROES);
