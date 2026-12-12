import { describe, expect, it } from 'vitest';
import { validateDeck } from '../src/deck';
import { FIX_CARDS, FIX_DB } from './fixtures';

const twice = (ids: string[]) => ids.flatMap((id) => [id, id]);
const legalIds = FIX_CARDS.filter(
  (c) => !c.token && c.rarity !== 'legendary' && c.faction === 'neutral' && c.id !== 't-vanilla-1-1',
)
  .slice(0, 14)
  .map((c) => c.id);
// 14 distinct cards x2 + 2 more cards = 30 (the last two are one copy each of two further ids)
const legal30 = [...twice(legalIds), 't-vanilla-1-1', 't-vanilla-1-1'];
const swap = (deck: string[], from: number, ...to: string[]) => [...deck.slice(0, from), ...to, ...deck.slice(from + to.length)];

describe('validateDeck', () => {
  it('accepts 30 legal cards', () => {
    expect(legal30).toHaveLength(30);
    expect(validateDeck(legal30, 't-hero', FIX_DB)).toEqual([]);
  });
  it('names each problem', () => {
    expect(validateDeck(legal30.slice(1), 't-hero', FIX_DB)).toContainEqual({ code: 'size' });
    expect(validateDeck([...legal30.slice(3), 'x', 'x', 'x'], 't-hero', FIX_DB)).toContainEqual({ code: 'unknown', cardId: 'x' });
    expect(validateDeck(swap(legal30, 0, 't-vanilla-1-1'), 't-hero', FIX_DB)).toContainEqual({ code: 'copies', cardId: 't-vanilla-1-1' });
    expect(validateDeck(swap(legal30, 0, 't-legend', 't-legend'), 't-hero', FIX_DB)).toContainEqual({ code: 'legendary', cardId: 't-legend' });
    expect(validateDeck(swap(legal30, 0, 't-other'), 't-hero', FIX_DB)).toContainEqual({ code: 'faction', cardId: 't-other' });
    expect(validateDeck(swap(legal30, 0, 'tok-welcome'), 't-hero', FIX_DB)).toContainEqual({ code: 'token', cardId: 'tok-welcome' });
  });
  it('allows a single legendary and two copies of a card', () => {
    expect(validateDeck(swap(legal30, 0, 't-legend'), 't-hero', FIX_DB)).toEqual([]);
  });
});
