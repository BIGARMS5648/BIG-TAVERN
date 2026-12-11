import type { CardDef, Keyword } from '@big-tavern/engine';

const KEYWORD_VALUE: Record<Keyword, number> = { guard: 1, charge: 1.5, shield: 1.5, poison: 1.5, stealth: 1, lifesteal: 1 };

/** What a minion's stats, keywords and drawbacks add up to. First estimate; the simulator is the real check. */
export function statBudget(def: CardDef): number {
  if (def.type !== 'minion') throw new Error(`statBudget: ${def.id} is not a minion`);
  let total = (def.atk ?? 0) + (def.hp ?? 0);
  for (const k of def.keywords ?? []) total += KEYWORD_VALUE[k];
  total -= 1.5 * (def.windup ?? 0);
  if (def.overheat !== undefined) total -= 1;
  return total;
}

export function expectedBudget(cost: number): number {
  return 2 * cost + 1;
}
