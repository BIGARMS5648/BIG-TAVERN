import { describe, expect, it } from 'vitest';
import { validateDeck } from '@big-tavern/engine';
import { DB, STARTER_DECKS } from '../src/index';

describe('STARTER_DECKS', () => {
  it.each(Object.entries(STARTER_DECKS))('%s is a legal deck', (_, d) => {
    expect(validateDeck(d.cards, d.hero, DB)).toEqual([]);
  });
  it('each starter deck uses its own hero', () => {
    expect(STARTER_DECKS['machine-starter'].hero).toBe('hero-machine');
    expect(STARTER_DECKS['tavern-starter'].hero).toBe('hero-tavern');
  });
});
