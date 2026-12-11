import { describe, expect, it } from 'vitest';
import { buildContentDb, ContentError, recipeKey } from '../src/content/db';
import type { Tri } from '../src/content/types';
import { tinyInput } from './fixtures';

describe('buildContentDb', () => {
  it('builds the tiny db', () => {
    const db = buildContentDb(tinyInput());
    expect(Object.keys(db.units).sort()).toEqual(['creep1', 'g1a', 'g1b', 'g2', 'g3']);
    expect(db.components).toEqual(['a', 'b']);
    expect(db.creepTeams['c1']?.units.length).toBe(1);
  });

  it('resolves recipes regardless of order', () => {
    const db = buildContentDb(tinyInput());
    expect(db.recipe['a+b']).toBe('ab');
    expect(db.recipe[recipeKey('b', 'a')]).toBe('ab');
  });

  it('sorts guestsByCost and lists guests only', () => {
    const db = buildContentDb(tinyInput());
    expect(db.guestsByCost[0]).toEqual(['g1a', 'g1b']);
    expect(db.guestsByCost[1]).toEqual(['g2']);
    expect(db.guestsByCost[4]).toEqual([]);
  });

  it('allows a completed item from the same component twice', () => {
    const input = tinyInput();
    input.items.push({ id: 'aa', name: 'aa', kind: 'completed', from: ['a', 'a'], stats: {}, effect: null, text: 't' });
    expect(buildContentDb(input).recipe['a+a']).toBe('aa');
  });

  it('defaults missing ap to 100 without mutating input', () => {
    const input = tinyInput();
    const u = input.units[0]!;
    delete (u.stats as Partial<typeof u.stats>).ap;
    const db = buildContentDb(input);
    expect(db.units['g1b']?.stats.ap).toBe(100);
    expect('ap' in u.stats).toBe(false);
  });

  it('throws on duplicate unit id', () => {
    const input = tinyInput();
    input.units.push({ ...input.units[0]! });
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on duplicate trait id', () => {
    const input = tinyInput();
    input.traits.push({ ...input.traits[0]! });
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on duplicate item id', () => {
    const input = tinyInput();
    input.items.push({ ...input.items[0]! });
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on duplicate creep team key', () => {
    const input = tinyInput();
    input.creepTeams.push({ ...input.creepTeams[0]! });
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on unknown trait reference', () => {
    const input = tinyInput();
    input.units[0]!.traits = ['nope'];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on unknown summon unit reference', () => {
    const input = tinyInput();
    input.units[0]!.skill.effects = [{ kind: 'summon', unitId: 'nope', count: [1, 1, 1] }];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on unknown creep team unit reference', () => {
    const input = tinyInput();
    input.creepTeams[0]!.units[0]!.unitId = 'nope';
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on unknown item reference in from', () => {
    const input = tinyInput();
    input.items[2]!.from = ['a', 'nope'];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws when a param array length differs from the breakpoint count', () => {
    const input = tinyInput();
    input.traits[0]!.params = { bonus: [10] };
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws when from names a non-component', () => {
    const input = tinyInput();
    input.items.push({ id: 'x', name: 'x', kind: 'completed', from: ['ab', 'a'], stats: {}, effect: null, text: 't' });
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws when a completed item has no from', () => {
    const input = tinyInput();
    delete input.items[2]!.from;
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws when a component has from', () => {
    const input = tinyInput();
    input.items[0]!.from = ['a', 'b'];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on two completed items with the same recipe', () => {
    const input = tinyInput();
    input.items.push({ id: 'ba', name: 'ba', kind: 'completed', from: ['b', 'a'], stats: {}, effect: null, text: 't' });
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a Tri of the wrong length in Amount.base', () => {
    const input = tinyInput();
    input.units[0]!.skill.effects = [
      { kind: 'damage', dmg: 'true', amount: { base: [1, 2] as unknown as Tri, scale: 'flat' }, area: { shape: 'target' } },
    ];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a Tri of the wrong length in stun ticks', () => {
    const input = tinyInput();
    input.units[0]!.skill.effects = [{ kind: 'stun', ticks: [1, 2] as unknown as Tri, area: { shape: 'target' } }];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a Tri of the wrong length in chain bounces', () => {
    const input = tinyInput();
    input.units[0]!.skill.effects = [
      { kind: 'chain', dmg: 'magic', amount: { base: [1, 2, 3], scale: 'flat' }, bounces: [1, 2, 3, 4] as unknown as Tri },
    ];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a Tri of the wrong length in summon count', () => {
    const input = tinyInput();
    input.units[0]!.skill.effects = [{ kind: 'summon', unitId: 'g2', count: [1] as unknown as Tri }];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a Tri of the wrong length in mana amount', () => {
    const input = tinyInput();
    input.units[0]!.skill.effects = [{ kind: 'mana', amount: [] as unknown as Tri, area: { shape: 'self' } }];
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a guest cost above 5', () => {
    const input = tinyInput();
    input.units[0]!.cost = 6 as unknown as 5;
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });

  it('throws on a guest cost below 1', () => {
    const input = tinyInput();
    input.units[0]!.cost = 0 as unknown as 1;
    expect(() => buildContentDb(input)).toThrow(ContentError);
  });
});
