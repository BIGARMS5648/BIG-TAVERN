import type { CardDb } from './types';

export type DeckProblem = {
  code: 'size' | 'copies' | 'legendary' | 'faction' | 'token' | 'unknown';
  cardId?: string;
};

export const DECK_SIZE = 30;
export const MAX_COPIES = 2;

/** Check a deck against the deck rules; an empty list means the deck is legal. */
export function validateDeck(cards: string[], heroId: string, db: CardDb): DeckProblem[] {
  const problems: DeckProblem[] = [];
  if (cards.length !== DECK_SIZE) problems.push({ code: 'size' });

  const known = new Map(db.cards().map((c) => [c.id, c]));
  const heroFaction = db.hero(heroId).faction;
  const counts = new Map<string, number>();
  for (const id of cards) counts.set(id, (counts.get(id) ?? 0) + 1);

  for (const [id, n] of counts) {
    const card = known.get(id);
    if (!card) {
      problems.push({ code: 'unknown', cardId: id });
      continue;
    }
    if (card.token) problems.push({ code: 'token', cardId: id });
    if (card.faction !== 'neutral' && card.faction !== heroFaction) problems.push({ code: 'faction', cardId: id });
    if (card.rarity === 'legendary') {
      if (n > 1) problems.push({ code: 'legendary', cardId: id });
    } else if (n > MAX_COPIES) {
      problems.push({ code: 'copies', cardId: id });
    }
  }
  return problems;
}
