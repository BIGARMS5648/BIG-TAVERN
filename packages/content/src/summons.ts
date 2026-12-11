import { DEFAULT_CRIT_BP, DEFAULT_CRIT_DMG_BP } from '@big-tavern/sim';
import type { SkillDef, StatBlock, UnitDef } from '@big-tavern/sim';

export const NO_SKILL: SkillDef = { name: '없음', target: 'self', effects: [], text: '' };

export function plainStats(s: Partial<StatBlock> & Pick<StatBlock, 'hp' | 'ad' | 'asMilli' | 'range'>): StatBlock {
  return {
    ap: 100,
    armor: 0,
    mr: 0,
    maxMana: 0,
    startMana: 0,
    critBp: DEFAULT_CRIT_BP,
    critDmgBp: DEFAULT_CRIT_DMG_BP,
    ...s,
  };
}

export const summons: UnitDef[] = [
  {
    id: 'masterwork',
    name: '대작 기계',
    cost: 1,
    traits: [],
    role: 'front',
    stats: plainStats({ hp: 700, ad: 45, armor: 30, mr: 30, asMilli: 600, range: 1 }),
    skill: { ...NO_SKILL, effects: [] },
    kind: 'summon',
  },
  {
    id: 'wraith-knight',
    name: '망령 기사',
    cost: 1,
    traits: [],
    role: 'front',
    stats: plainStats({ hp: 900, ad: 70, armor: 40, mr: 40, asMilli: 700, range: 1 }),
    skill: { ...NO_SKILL, effects: [] },
    kind: 'summon',
  },
  {
    id: 'tree-spirit',
    name: '나무 정령',
    cost: 1,
    traits: [],
    role: 'front',
    stats: plainStats({ hp: 500, ad: 40, armor: 25, mr: 25, asMilli: 650, range: 1 }),
    skill: { ...NO_SKILL, effects: [] },
    kind: 'summon',
  },
];
