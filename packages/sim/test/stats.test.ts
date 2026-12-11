import { describe, expect, it } from 'vitest';
import { buildContentDb } from '../src/content/db';
import { attackIntervalTicks, deriveStats } from '../src/battle/stats';
import { tinyInput } from './fixtures';

function variantDb() {
  const input = tinyInput();
  input.items.push(
    { id: 'iron-blade', name: 'iron-blade', kind: 'component', stats: { ad: 12 }, effect: null, text: 'test' },
    {
      id: 'twin-greatsword',
      name: 'twin-greatsword',
      kind: 'completed',
      from: ['iron-blade', 'iron-blade'],
      stats: { ad: 34 },
      effect: 'bonusAttackDamage',
      text: 'test',
    },
    { id: 'quick', name: 'quick', kind: 'component', stats: { asBp: 1500, startMana: 10 }, effect: null, text: 'test' },
    { id: 'quick2', name: 'quick2', kind: 'component', stats: { asBp: 2000, critBp: 500 }, effect: null, text: 'test' },
  );
  const def = input.units[0]!;
  def.stats = { ...def.stats, hp: 500, ad: 50 };
  return { db: buildContentDb(input), def };
}

describe('deriveStats', () => {
  it('scales hp and ad by star', () => {
    const { db, def } = variantDb();
    const s2 = deriveStats(def, 2, [], db);
    expect(s2.hp).toBe(900);
    expect(s2.ad).toBe(90);
    expect(deriveStats(def, 3, [], db).hp).toBe(1620);
    expect(deriveStats(def, 1, [], db).hp).toBe(500);
    expect(s2.armor).toBe(def.stats.armor);
    expect(s2.asBp).toBe(0);
  });

  it('adds item stats after star scaling', () => {
    const { db, def } = variantDb();
    expect(deriveStats(def, 2, ['iron-blade'], db).ad).toBe(102);
    expect(deriveStats(def, 1, ['twin-greatsword'], db).ad).toBe(84);
  });

  it('sums asBp and other item fields', () => {
    const { db, def } = variantDb();
    const s = deriveStats(def, 1, ['quick', 'quick2'], db);
    expect(s.asBp).toBe(3500);
    expect(s.startMana).toBe(def.stats.startMana + 10);
    expect(s.critBp).toBe(def.stats.critBp + 500);
  });

  it('does not mutate def and throws on unknown item', () => {
    const { db, def } = variantDb();
    const before = JSON.stringify(def);
    deriveStats(def, 3, ['iron-blade'], db);
    expect(JSON.stringify(def)).toBe(before);
    expect(() => deriveStats(def, 1, ['nope'], db)).toThrow(/nope/);
  });
});

describe('attackIntervalTicks', () => {
  const { def } = variantDb();
  const base = { ...def.stats, asBp: 0 };
  it('matches the brief', () => {
    expect(attackIntervalTicks({ ...base, asMilli: 700 })).toBe(28);
    expect(attackIntervalTicks({ ...base, asMilli: 700, asBp: 10000 })).toBe(14);
    expect(attackIntervalTicks({ ...base, asMilli: 100000 })).toBe(4);
  });
});
