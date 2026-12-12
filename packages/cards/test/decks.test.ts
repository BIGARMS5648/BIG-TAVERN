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
  it.each(Object.entries(STARTER_DECKS))('%s is coherent: payoffs have enablers, every archetype is present', (_, d) => {
    const cards = d.cards.map((id) => DB.card(id));
    const parts = cards.filter((c) => c.equip?.part).length;
    for (const c of cards.filter((x) => x.abilities?.some((a) => a.on === 'complete'))) {
      expect(parts, `${c.id} needs parts`).toBeGreaterThanOrEqual(3);
    }
    const faction = DB.hero(d.hero).faction;
    const archs = new Set(DB.cards().filter((c) => c.faction === faction && c.arch && c.arch !== 'core').map((c) => c.arch));
    expect(archs.size).toBe(3);
    for (const a of archs) {
      expect(cards.filter((c) => c.arch === a).length, `archetype ${a}`).toBeGreaterThanOrEqual(4);
    }
  });
});
