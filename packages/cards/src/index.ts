import { makeDb } from '@big-tavern/engine';
import type { CardDb, CardDef, HeroDef } from '@big-tavern/engine';
import { renderCardText } from './text';
import { TOKENS } from './tokens';
import { HEROES } from './heroes';
import { MACHINE } from './sets/machine';
import { TAVERN } from './sets/tavern';

export { josa } from './josa';
export type { JosaPair } from './josa';
export { renderCardText, renderHeroText } from './text';
export { expectedBudget, statBudget } from './budget';
export { TOKENS, HEROES, MACHINE, TAVERN };
export { STARTER_DECKS } from './decks';

/** Build the game's card database, filling every card's `text` from its data. */
export function buildDb(cards: CardDef[], heroes: HeroDef[]): CardDb {
  const plain = makeDb(cards, heroes);
  return makeDb(cards.map((c) => ({ ...c, text: renderCardText(c, plain) })), heroes);
}

/** Every card in the game: tokens first, then each theme group's set. */
export const ALL_CARDS: CardDef[] = [...TOKENS, ...MACHINE, ...TAVERN];

/** The game's card database. */
export const DB: CardDb = buildDb(ALL_CARDS, HEROES);
