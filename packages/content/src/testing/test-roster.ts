import { buildContentDb } from '@big-tavern/sim';
import type { ContentDb, EffectDef, SkillDef, Tri, UnitDef } from '@big-tavern/sim';
import { baseContent } from '../index';
import { plainStats } from '../summons';

// Provisional guests for engine tests and balance work. Not the shipped roster.

const FRONT_JOBS = new Set(['shieldbearer', 'duelist', 'berserker', 'blademaster', 'commander']);

const t = (a: number, b: number, c: number): Tri => [a, b, c];
const j = (x: Tri): string => x.join('/');

type Row = {
  id: string;
  name: string;
  faction: string;
  job: string;
  cost: UnitDef['cost'];
  hp: number;
  ad: number;
  range: number;
  maxMana: number;
  startMana: number;
  skill: SkillDef;
};

function skill(name: string, target: SkillDef['target'], effects: EffectDef[], text: string): SkillDef {
  return { name, target, effects, text };
}

const dmgBase = t(150, 225, 340);
const rows: Row[] = [
  // gearworks
  {
    id: 'test-gw-shieldbearer-1', name: '시험-톱니 방패병', faction: 'gearworks', job: 'shieldbearer', cost: 1,
    hp: 570, ad: 46, range: 1, maxMana: 60, startMana: 0,
    skill: skill('증기 방벽', 'self', [{ kind: 'shield', amount: { base: t(200, 300, 450), scale: 'flat' }, ticks: 100, area: { shape: 'self' } }],
      `${j(t(200, 300, 450))}의 보호막을 100틱 동안 얻는다.`),
  },
  {
    id: 'test-gw-artillery-1', name: '시험-톱니 포수', faction: 'gearworks', job: 'artillery', cost: 1,
    hp: 540, ad: 48, range: 4, maxMana: 80, startMana: 10,
    skill: skill('증기포', 'densest', [{ kind: 'damage', dmg: 'magic', amount: { base: dmgBase, scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } }],
      `가장 밀집한 곳 주변 적에게 마법 피해 ${j(dmgBase)}.`),
  },
  {
    id: 'test-gw-commander-2', name: '시험-톱니 감독관', faction: 'gearworks', job: 'commander', cost: 2,
    hp: 720, ad: 56, range: 1, maxMana: 70, startMana: 20,
    skill: skill('작업 개시', 'self', [{ kind: 'buff', stat: 'ad', amount: { base: t(10, 15, 25), scale: 'flat' }, ticks: 100, area: { shape: 'allAllies' } }],
      `모든 아군의 공격력이 100틱 동안 ${j(t(10, 15, 25))} 오른다.`),
  },
  {
    id: 'test-gw-marksman-3', name: '시험-톱니 저격수', faction: 'gearworks', job: 'marksman', cost: 3,
    hp: 830, ad: 67, range: 4, maxMana: 90, startMana: 0,
    skill: skill('조준 사격', 'farthest', [{ kind: 'damage', dmg: 'physical', amount: { base: t(20000, 30000, 45000), scale: 'adBp' }, area: { shape: 'target' } }],
      `가장 먼 적에게 공격력의 ${j(t(200, 300, 450))}%만큼 물리 피해.`),
  },
  {
    id: 'test-gw-artillery-4', name: '시험-톱니 대포장', faction: 'gearworks', job: 'artillery', cost: 4,
    hp: 1010, ad: 78, range: 4, maxMana: 100, startMana: 30,
    skill: skill('대작 조립', 'self', [{ kind: 'summon', unitId: 'masterwork', count: t(1, 1, 2) }],
      `대작 기계 ${j(t(1, 1, 2))}기를 불러낸다.`),
  },
  // oathbound
  {
    id: 'test-ob-duelist-1', name: '시험-서약 결투사', faction: 'oathbound', job: 'duelist', cost: 1,
    hp: 560, ad: 44, range: 1, maxMana: 60, startMana: 10,
    skill: skill('검 끝의 맹세', 'current', [{ kind: 'stun', ticks: t(20, 30, 40), area: { shape: 'target' } }],
      `대상을 ${j(t(20, 30, 40))}틱 동안 기절시킨다.`),
  },
  {
    id: 'test-ob-sage-2', name: '시험-서약 점술사', faction: 'oathbound', job: 'sage', cost: 2,
    hp: 680, ad: 52, range: 4, maxMana: 80, startMana: 20,
    skill: skill('영혼 사슬', 'current', [{ kind: 'chain', dmg: 'magic', amount: { base: t(100, 150, 230), scale: 'ap' }, bounces: t(2, 3, 4) }],
      `마법 피해 ${j(t(100, 150, 230))}가 적 사이를 ${j(t(2, 3, 4))}번 튄다.`),
  },
  {
    id: 'test-ob-berserker-2', name: '시험-서약 광전사', faction: 'oathbound', job: 'berserker', cost: 2,
    hp: 740, ad: 58, range: 1, maxMana: 70, startMana: 0,
    skill: skill('죽음의 도약', 'farthest', [
      { kind: 'leap', to: 'farthestEnemy' },
      { kind: 'damage', dmg: 'physical', amount: { base: t(15000, 22500, 34000), scale: 'adBp' }, area: { shape: 'radius', center: 'self', r: 1 } },
    ], `가장 먼 적에게 뛰어들어 주변 적에게 공격력의 ${j(t(150, 225, 340))}%만큼 물리 피해.`),
  },
  {
    id: 'test-ob-herbalist-3', name: '시험-서약 약사', faction: 'oathbound', job: 'herbalist', cost: 3,
    hp: 880, ad: 63, range: 3, maxMana: 90, startMana: 10,
    skill: skill('쓴 약초', 'lowestHpAlly', [{ kind: 'heal', amount: { base: t(200, 300, 450), scale: 'ap' }, area: { shape: 'target' } }],
      `체력이 가장 낮은 아군을 ${j(t(200, 300, 450))}만큼 치유한다.`),
  },
  {
    id: 'test-ob-shieldbearer-4', name: '시험-서약 방패기사', faction: 'oathbound', job: 'shieldbearer', cost: 4,
    hp: 1060, ad: 72, range: 1, maxMana: 100, startMana: 20,
    skill: skill('망령 소환', 'self', [{ kind: 'summon', unitId: 'wraith-knight', count: t(1, 1, 2) }],
      `망령 기사 ${j(t(1, 1, 2))}기를 불러낸다.`),
  },
  // frostfang
  {
    id: 'test-ff-blademaster-1', name: '시험-서리 검객', faction: 'frostfang', job: 'blademaster', cost: 1,
    hp: 560, ad: 47, range: 1, maxMana: 60, startMana: 0,
    skill: skill('서리 돌진', 'current', [
      { kind: 'leap', to: 'behindTarget' },
      { kind: 'damage', dmg: 'physical', amount: { base: t(12000, 18000, 27000), scale: 'adBp' }, area: { shape: 'target' } },
    ], `대상 뒤로 뛰어넘어 공격력의 ${j(t(120, 180, 270))}%만큼 물리 피해.`),
  },
  {
    id: 'test-ff-marksman-1', name: '시험-서리 사냥꾼', faction: 'frostfang', job: 'marksman', cost: 1,
    hp: 530, ad: 49, range: 4, maxMana: 70, startMana: 10,
    skill: skill('얼음 화살', 'current', [{ kind: 'damage', dmg: 'physical', amount: { base: t(18000, 27000, 40000), scale: 'adBp' }, area: { shape: 'target' } }],
      `대상에게 공격력의 ${j(t(180, 270, 400))}%만큼 물리 피해.`),
  },
  {
    id: 'test-ff-bard-2', name: '시험-서리 나팔수', faction: 'frostfang', job: 'bard', cost: 2,
    hp: 670, ad: 54, range: 3, maxMana: 80, startMana: 30,
    skill: skill('늑대 울음', 'self', [{ kind: 'mana', amount: t(10, 15, 20), area: { shape: 'allAllies' } }],
      `모든 아군의 마나를 ${j(t(10, 15, 20))} 채운다.`),
  },
  {
    id: 'test-ff-berserker-3', name: '시험-서리 사냥꾼장', faction: 'frostfang', job: 'berserker', cost: 3,
    hp: 870, ad: 70, range: 1, maxMana: 90, startMana: 0,
    skill: skill('피의 갈증', 'self', [{ kind: 'buff', stat: 'asBp', amount: { base: t(3000, 4500, 7000), scale: 'flat' }, ticks: 80, area: { shape: 'self' } }],
      `80틱 동안 공격 속도가 ${j(t(3000, 4500, 7000))}bp 오른다.`),
  },
  {
    id: 'test-ff-herbalist-4', name: '시험-서리 약초꾼장', faction: 'frostfang', job: 'herbalist', cost: 4,
    hp: 980, ad: 76, range: 3, maxMana: 100, startMana: 10,
    skill: skill('북방 약술', 'self', [{ kind: 'heal', amount: { base: t(120, 180, 270), scale: 'ap' }, area: { shape: 'allAllies' } }],
      `모든 아군을 ${j(t(120, 180, 270))}만큼 치유한다.`),
  },
  // backalley
  {
    id: 'test-ba-blademaster-1', name: '시험-뒷골목 칼잡이', faction: 'backalley', job: 'blademaster', cost: 1,
    hp: 580, ad: 45, range: 1, maxMana: 60, startMana: 20,
    skill: skill('급소 찌르기', 'current', [{ kind: 'damage', dmg: 'true', amount: { base: t(60, 90, 140), scale: 'flat' }, area: { shape: 'target' } }],
      `대상에게 고정 피해 ${j(t(60, 90, 140))}.`),
  },
  {
    id: 'test-ba-duelist-2', name: '시험-뒷골목 협객', faction: 'backalley', job: 'duelist', cost: 2,
    hp: 690, ad: 55, range: 1, maxMana: 70, startMana: 10,
    skill: skill('뒤통수', 'current', [
      { kind: 'leap', to: 'behindTarget' },
      { kind: 'stun', ticks: t(10, 15, 20), area: { shape: 'target' } },
    ], `대상 뒤로 뛰어넘어 ${j(t(10, 15, 20))}틱 동안 기절시킨다.`),
  },
  {
    id: 'test-ba-bard-2', name: '시험-뒷골목 가수', faction: 'backalley', job: 'bard', cost: 2,
    hp: 660, ad: 53, range: 3, maxMana: 80, startMana: 20,
    skill: skill('흥겨운 가락', 'self', [{ kind: 'buff', stat: 'asBp', amount: { base: t(1500, 2200, 3500), scale: 'flat' }, ticks: 100, area: { shape: 'allAllies' } }],
      `모든 아군의 공격 속도가 100틱 동안 ${j(t(1500, 2200, 3500))}bp 오른다.`),
  },
  {
    id: 'test-ba-sage-3', name: '시험-뒷골목 점쟁이', faction: 'backalley', job: 'sage', cost: 3,
    hp: 820, ad: 64, range: 4, maxMana: 90, startMana: 0,
    skill: skill('운명의 주사위', 'densest', [
      { kind: 'damage', dmg: 'magic', amount: { base: t(180, 270, 400), scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } },
    ], `가장 밀집한 곳 주변 적에게 마법 피해 ${j(t(180, 270, 400))}.`),
  },
  {
    id: 'test-ba-commander-4', name: '시험-뒷골목 두목', faction: 'backalley', job: 'commander', cost: 4,
    hp: 1030, ad: 80, range: 1, maxMana: 100, startMana: 30,
    skill: skill('판돈 걸기', 'self', [{ kind: 'shield', amount: { base: t(250, 380, 560), scale: 'flat' }, ticks: 120, area: { shape: 'allAllies' } }],
      `모든 아군이 120틱 동안 보호막 ${j(t(250, 380, 560))}을 얻는다.`),
  },
];

export const testRoster: UnitDef[] = rows.map((r) => {
  const front = FRONT_JOBS.has(r.job);
  return {
    id: r.id,
    name: r.name,
    cost: r.cost,
    traits: [r.faction, r.job],
    role: front ? 'front' : 'back',
    stats: plainStats({
      hp: r.hp,
      ad: r.ad,
      armor: front ? 35 : 20,
      mr: front ? 35 : 20,
      asMilli: front ? 650 : 750,
      range: r.range,
      maxMana: r.maxMana,
      startMana: r.startMana,
    }),
    skill: r.skill,
    kind: 'guest',
  };
});

export function testContent(): ContentDb {
  return buildContentDb({ ...baseContent, units: [...baseContent.units, ...testRoster] });
}
