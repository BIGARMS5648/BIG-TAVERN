import { WELCOME_DRINK } from '@big-tavern/engine';
import type { CardDef } from '@big-tavern/engine';

/** The 1/1 machine the machine hero and several machine cards summon. */
export const COG = 'tok-cog';

/** Cards that only come into being during play; they never go in a deck. */
export const TOKENS: CardDef[] = [
  {
    id: WELCOME_DRINK, name: '환영주', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, token: true,
    abilities: [{ on: 'cast', do: [{ k: 'tip', n: 1 }] }],
  },
  { id: COG, name: '톱니 조각', faction: 'machine', type: 'minion', rarity: 'common', cost: 1, atk: 1, hp: 1, tribe: 'machine', token: true },
];
