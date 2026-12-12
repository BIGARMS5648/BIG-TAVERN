import { describe, expect, it } from 'vitest';
import type { CardDef } from '@big-tavern/engine';
import { expectedBudget, statBudget } from '../src/budget';

const minion = (p: Partial<CardDef>): CardDef => ({ id: 'x', name: 'x', faction: 'neutral', rarity: 'common', cost: 1, type: 'minion', atk: 1, hp: 1, ...p });

describe('statBudget', () => {
  it('vanilla 4-cost 4/5 is on budget; guard counts 1', () => {
    expect(statBudget({ type: 'minion', cost: 4, atk: 4, hp: 5 } as CardDef)).toBe(expectedBudget(4));
    expect(statBudget({ type: 'minion', cost: 2, atk: 2, hp: 2, keywords: ['guard'] } as CardDef)).toBe(5);
  });
  it('expectedBudget is 2·cost + 1', () => {
    expect(expectedBudget(0)).toBe(1);
    expect(expectedBudget(10)).toBe(21);
  });
  it('prices every keyword', () => {
    const v = (k: CardDef['keywords']) => statBudget(minion({ keywords: k }));
    expect(v(['guard'])).toBe(3);
    expect(v(['charge'])).toBe(3.5);
    expect(v(['shield'])).toBe(3.5);
    expect(v(['poison'])).toBe(3.5);
    expect(v(['stealth'])).toBe(3);
    expect(v(['lifesteal'])).toBe(3);
    expect(v(['guard', 'charge'])).toBe(4.5);
  });
  it('deducts 1.5 per windup turn and 1 for overheat', () => {
    expect(statBudget(minion({ atk: 5, hp: 5, windup: 2 }))).toBe(7);
    expect(statBudget(minion({ atk: 5, hp: 5, overheat: 3 }))).toBe(9);
  });
  it('throws for non-minions', () => {
    for (const type of ['spell', 'trap', 'equipment'] as const) expect(() => statBudget(minion({ type }))).toThrow();
  });
});
