import { makeDb } from '@big-tavern/engine';
import type { CardDb, CardDef, HeroDef } from '@big-tavern/engine';
import { renderCardText } from './text';

export { josa } from './josa';
export type { JosaPair } from './josa';
export { renderCardText, renderHeroText } from './text';
export { expectedBudget, statBudget } from './budget';

/** Build the game's card database, filling every card's `text` from its data. */
export function buildDb(cards: CardDef[], heroes: HeroDef[]): CardDb {
  const plain = makeDb(cards, heroes);
  return makeDb(cards.map((c) => ({ ...c, text: renderCardText(c, plain) })), heroes);
}
