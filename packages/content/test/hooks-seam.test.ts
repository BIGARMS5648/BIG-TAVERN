import { describe, expect, it } from 'vitest';
import { itemHooks, traitHooks } from '@big-tavern/sim';
import { FACTION_PARAMS, JOB_PARAMS } from '../../sim/test/hook-params';
import { testContent } from '../src/testing/test-roster';

// The seam between the content data and the sim's hook registries: both sides are edited by later plans (the real
// roster, stage-3 factions and unique items), and a drift between them must fail here, not silently in a battle.
const db = testContent();

describe('content <-> sim hook seam', () => {
  it('every implemented trait has a hook factory, and every hook factory belongs to an implemented trait', () => {
    const implemented = Object.values(db.traits)
      .filter((t) => t.implemented)
      .map((t) => t.id)
      .sort();
    expect(Object.keys(traitHooks).sort()).toEqual(implemented);
  });

  it('every item effect key has an item hook, and every item hook is used by an item', () => {
    const effects = new Set<string>();
    for (const item of Object.values(db.items)) if (item.effect !== null) effects.add(item.effect);
    const missing = [...effects].filter((e) => !Object.hasOwn(itemHooks, e));
    expect(missing).toEqual([]);
    const unused = Object.keys(itemHooks).filter((k) => !effects.has(k));
    expect(unused).toEqual([]);
  });

  it('the trait params the sim tests build their fixtures from equal the content params', () => {
    const fixtures = { ...FACTION_PARAMS, ...JOB_PARAMS };
    for (const t of Object.values(db.traits)) {
      if (!t.implemented) continue;
      expect(fixtures[t.id], `the sim fixtures have params for ${t.id}`).toEqual(t.params);
    }
    for (const id of Object.keys(fixtures)) {
      expect(db.traits[id]?.implemented, `${id} is an implemented content trait`).toBe(true);
    }
  });
});
