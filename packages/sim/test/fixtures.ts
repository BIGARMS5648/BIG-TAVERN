import { expect } from 'vitest';
import { simulateBattle } from '../src/battle/sim';
import { itemHooks, traitHooks } from '../src/battle/traits';
import type { BattleEvent, BattleInput, PlacedUnit } from '../src/battle/types';
import { buildContentDb } from '../src/content/db';
import type { ContentDb, ContentInput, SkillDef, UnitDef } from '../src/content/types';
import { hexKey, type Hex } from '../src/core/hex';

function unit(id: string, cost: UnitDef['cost'], traits: string[], role: UnitDef['role']): UnitDef {
  return {
    id,
    name: id,
    cost,
    traits,
    role,
    kind: 'guest',
    stats: {
      hp: 600,
      ad: 50,
      ap: 100,
      armor: 30,
      mr: 30,
      asMilli: 800,
      range: role === 'front' ? 1 : 3,
      maxMana: 60,
      startMana: 0,
      critBp: 2500,
      critDmgBp: 14000,
    },
    skill: {
      name: `${id}-skill`,
      target: 'current',
      effects: [
        {
          kind: 'damage',
          dmg: 'magic',
          amount: { base: [100, 150, 225], scale: 'ap' },
          area: { shape: 'target' },
        },
      ],
      text: 'test',
    },
  };
}

export function tinyInput(): ContentInput {
  return {
    units: [
      unit('g1b', 1, ['fac'], 'front'),
      unit('g1a', 1, ['job'], 'back'),
      unit('g2', 2, ['fac', 'job'], 'front'),
      unit('g3', 3, [], 'back'),
      { ...unit('creep1', 1, [], 'front'), kind: 'creep' },
    ],
    traits: [
      {
        id: 'fac',
        name: 'fac',
        kind: 'faction',
        breakpoints: [2, 4],
        params: { bonus: [10, 20] },
        text: 'test',
        implemented: false,
      },
      {
        id: 'job',
        name: 'job',
        kind: 'job',
        breakpoints: [2],
        params: { bonus: [5] },
        text: 'test',
        implemented: false,
      },
    ],
    items: [
      { id: 'a', name: 'a', kind: 'component', stats: { ad: 10 }, effect: null, text: 'test' },
      { id: 'b', name: 'b', kind: 'component', stats: { hp: 100 }, effect: null, text: 'test' },
      { id: 'ab', name: 'ab', kind: 'completed', from: ['a', 'b'], stats: { ad: 10, hp: 100 }, effect: null, text: 'test' },
    ],
    creepTeams: [
      { key: 'c1', units: [{ unitId: 'creep1', local: { row: 0, col: 3 }, star: 1 }] },
    ],
  };
}

export function tinyDb(): ContentDb {
  return buildContentDb(tinyInput());
}

// ---------------------------------------------------------------- battle helpers

export function at(row: number, col: number): Hex {
  return { row, col };
}

export function placed(iid: number, unitId: string, local: Hex, star: 1 | 2 | 3 = 1, items: string[] = []): PlacedUnit {
  return { iid, unitId, star, items, local };
}

export function battle(side0: PlacedUnit[], side1: PlacedUnit[], seed = 1, stage = 2): BattleInput {
  return { seed, stage, sides: [{ units: side0, gearParts: 0 }, { units: side1, gearParts: 0 }] };
}

function baseUnit(input: ContentInput, id: string): UnitDef {
  const u = input.units.find((x) => x.id === id);
  if (u === undefined) throw new Error(`no unit ${id}`);
  return u;
}

/** Adds a unit cloned from an existing fixture unit, with stat overrides and optionally its own skill. */
export function addUnit(
  input: ContentInput,
  id: string,
  from: string,
  stats: Partial<UnitDef['stats']>,
  traits: string[] = [],
  skill?: SkillDef,
): void {
  const src = structuredClone(baseUnit(input, from));
  input.units.push({ ...src, id, name: id, traits, stats: { ...src.stats, ...stats }, skill: skill ?? src.skill });
}

export function addProbeTrait(input: ContentInput, id: string, implemented = true): void {
  input.traits.push({ id, name: id, kind: 'unique', breakpoints: [1], params: {}, text: 'test', implemented });
}

export function dbWith(mod: (input: ContentInput) => void): ContentDb {
  const input = tinyInput();
  mod(input);
  return buildContentDb(input);
}

export function eventsOf(input: BattleInput, db: ContentDb): BattleEvent[] {
  const r = simulateBattle(input, db, { record: true });
  if (r.events === undefined) throw new Error('events not recorded');
  return r.events;
}

/** Rebuilds occupancy from spawn/move/leap/death events and checks it after every event. */
export function expectUniqueOccupancy(events: readonly BattleEvent[]): void {
  const pos = new Map<number, number>();
  for (const e of events) {
    if (e.k === 'spawn') pos.set(e.id, hexKey(e.hex));
    else if (e.k === 'move' || e.k === 'leap') pos.set(e.id, hexKey(e.to));
    else if (e.k === 'death') pos.delete(e.id);
    else continue;
    const keys = [...pos.values()];
    expect(new Set(keys).size, `two units share a hex at t=${e.t}`).toBe(keys.length);
  }
}

/**
 * A probe trait is "implemented" in its db, and buildHooks throws for an implemented trait without a hook, so a
 * test that carries one without setting its hook registers this no-op first (use it in beforeEach).
 */
export function registerNoopProbes(...ids: string[]): void {
  for (const id of ids) traitHooks[id] = () => ({});
}

/** Empties the trait and item hook registries (use in afterEach when a test registers probe hooks). */
export function clearHookRegistries(): void {
  for (const k of Object.keys(traitHooks)) delete traitHooks[k];
  for (const k of Object.keys(itemHooks)) delete itemHooks[k];
}
