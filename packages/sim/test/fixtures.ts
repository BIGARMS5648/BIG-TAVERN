import { buildContentDb } from '../src/content/db';
import type { ContentDb, ContentInput, UnitDef } from '../src/content/types';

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
        implemented: true,
      },
      {
        id: 'job',
        name: 'job',
        kind: 'job',
        breakpoints: [2],
        params: { bonus: [5] },
        text: 'test',
        implemented: true,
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
