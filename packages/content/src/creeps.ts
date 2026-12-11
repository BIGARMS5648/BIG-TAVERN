import { FILL_COLS } from '@big-tavern/sim';
import type { CreepTeam, UnitDef } from '@big-tavern/sim';
import { NO_SKILL, plainStats } from './summons';

function creep(id: string, name: string, stats: Parameters<typeof plainStats>[0]): UnitDef {
  return {
    id,
    name,
    cost: 1,
    traits: [],
    role: 'front',
    stats: plainStats(stats),
    skill: { ...NO_SKILL, effects: [] },
    kind: 'creep',
  };
}

export const creeps: UnitDef[] = [
  creep('sewer-rat', '시궁쥐', { hp: 300, ad: 25, asMilli: 700, range: 1 }),
  creep('thief-goblin', '좀도둑', { hp: 450, ad: 35, asMilli: 750, range: 1 }),
  creep('barrel-golem', '술통 골렘', { hp: 1400, ad: 60, armor: 40, asMilli: 550, range: 1 }),
];

// Columns fill outward from the centre (FILL_COLS); row 0 fills first, then row 1.
const COL_ORDER = FILL_COLS;

function team(key: string, groups: [string, number, 1 | 2 | 3][]): CreepTeam {
  const units: CreepTeam['units'] = [];
  let n = 0;
  for (const [unitId, count, star] of groups) {
    for (let i = 0; i < count; i++) {
      units.push({
        unitId,
        local: { row: Math.floor(n / COL_ORDER.length), col: COL_ORDER[n % COL_ORDER.length] as number },
        star,
      });
      n++;
    }
  }
  return { key, units };
}

export const creepTeams: CreepTeam[] = [
  team('1-2', [['sewer-rat', 2, 1]]),
  team('1-3', [['sewer-rat', 3, 1]]),
  team('1-4', [['sewer-rat', 2, 1], ['thief-goblin', 1, 1]]),
  team('2-7', [['barrel-golem', 2, 1]]),
  team('3-7', [['barrel-golem', 3, 1]]),
  team('4-7', [['barrel-golem', 3, 2]]),
  team('5-7', [['barrel-golem', 4, 2]]),
  team('6-7', [['barrel-golem', 3, 3]]),
];
