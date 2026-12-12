import { buildContentDb } from '@big-tavern/sim';
import type { ContentDb, EffectDef, SkillDef, Tri, UnitDef } from '@big-tavern/sim';
import { baseContent } from './base';
import { plainStats } from './summons';
import { FRONT_JOBS } from './traits';

// The stage-1 guests: 24 of them, 6 per faction. Stats follow the test roster's curves
// per cost and line, nudged by `hp`/`ad`/`as` percentages to fit each creature.

const t = (a: number, b: number, c: number): Tri => [a, b, c];
const j = (x: Tri): string => x.join('/');
/** adBp amounts are stored in basis points and shown as percent. */
const pct = (x: Tri): Tri => [x[0] / 100, x[1] / 100, x[2] / 100];

// [hp, ad] per cost, front then back (the test roster's curve).
const CURVE: Record<UnitDef['cost'], { front: [number, number]; back: [number, number] }> = {
  1: { front: [570, 46], back: [540, 48] },
  2: { front: [720, 56], back: [680, 54] },
  3: { front: [860, 68], back: [830, 66] },
  4: { front: [1040, 79], back: [1000, 77] },
  5: { front: [1040, 79], back: [1000, 77] },
};

type Row = {
  id: string;
  name: string;
  faction: string;
  jobs: string[];
  cost: UnitDef['cost'];
  /** Percent of the curve; 100 when omitted. */
  hp?: number;
  ad?: number;
  as?: number;
  range: number;
  maxMana: number;
  startMana: number;
  skill: SkillDef;
};

/** `{tN}` in the text becomes the tick duration of effect N, so text and data cannot drift. */
function skill(name: string, target: SkillDef['target'], effects: EffectDef[], text: string): SkillDef {
  const filled = text.replace(/\{t(\d)\}/g, (_, i: string) => {
    const e = effects[Number(i)];
    if (e === undefined || (e.kind !== 'shield' && e.kind !== 'buff')) throw new Error(`skill ${name}: no ticks on effect ${i}`);
    return String(e.ticks);
  });
  return { name, target, effects, text: filled };
}

const rows: Row[] = [
  // gearworks
  {
    id: 'gw-gnome-mechanic', name: '노움 정비공', faction: 'gearworks', jobs: ['shieldbearer'], cost: 1,
    hp: 105, range: 1, maxMana: 60, startMana: 0,
    skill: skill('수리 태세', 'self', [{ kind: 'shield', amount: { base: t(200, 300, 450), scale: 'flat' }, ticks: 100, area: { shape: 'self' } }],
      `${j(t(200, 300, 450))}의 보호막을 {t0}틱 동안 얻는다.`),
  },
  {
    // Throws bombs: range 3.
    id: 'gw-goblin-sapper', name: '고블린 폭파병', faction: 'gearworks', jobs: ['artillery'], cost: 1,
    hp: 92, ad: 105, range: 3, maxMana: 80, startMana: 10,
    skill: skill('꾸러미 폭탄', 'densest', [{ kind: 'damage', dmg: 'magic', amount: { base: t(150, 225, 340), scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } }],
      `가장 밀집한 곳 주변 적에게 마법 피해 ${j(t(150, 225, 340))}.`),
  },
  {
    id: 'gw-brass-inventor', name: '놋쇠팔 발명가', faction: 'gearworks', jobs: ['sage'], cost: 2,
    hp: 96, range: 4, maxMana: 80, startMana: 20,
    skill: skill('태엽 번개', 'current', [{ kind: 'chain', dmg: 'magic', amount: { base: t(100, 150, 230), scale: 'ap' }, bounces: t(2, 3, 4) }],
      `마법 피해 ${j(t(100, 150, 230))}가 적 사이를 ${j(t(2, 3, 4))}번 튄다.`),
  },
  {
    id: 'gw-drill-rider', name: '굴착기 운전수', faction: 'gearworks', jobs: ['berserker'], cost: 3,
    hp: 108, ad: 104, as: 95, range: 1, maxMana: 90, startMana: 0,
    skill: skill('굴착 돌진', 'farthest', [
      { kind: 'leap', to: 'farthestEnemy' },
      { kind: 'damage', dmg: 'physical', amount: { base: t(18000, 27000, 40000), scale: 'adBp' }, area: { shape: 'radius', center: 'self', r: 1 } },
    ], `가장 먼 적에게 뛰어들어 주변 적에게 공격력의 ${j(pct(t(18000, 27000, 40000)))}%만큼 물리 피해.`),
  },
  {
    // Throws gauntlet-fire from a distance: range 3.
    id: 'gw-gauntlet-girl', name: '증기 장갑 소녀', faction: 'gearworks', jobs: ['marksman'], cost: 3,
    range: 3, maxMana: 90, startMana: 0,
    skill: skill('증기 주먹 투척', 'farthest', [{ kind: 'damage', dmg: 'physical', amount: { base: t(20000, 30000, 45000), scale: 'adBp' }, area: { shape: 'target' } }],
      `가장 먼 적에게 공격력의 ${j(pct(t(20000, 30000, 45000)))}%만큼 물리 피해.`),
  },
  {
    id: 'gw-walker-gunner', name: '보행기 포수', faction: 'gearworks', jobs: ['artillery', 'shieldbearer'], cost: 4,
    hp: 108, as: 92, range: 4, maxMana: 100, startMana: 30,
    skill: skill('일제 사격', 'densest', [
      { kind: 'shield', amount: { base: t(200, 300, 450), scale: 'flat' }, ticks: 100, area: { shape: 'self' } },
      { kind: 'damage', dmg: 'magic', amount: { base: t(220, 330, 500), scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } },
    ], `${j(t(200, 300, 450))}의 보호막을 {t0}틱 동안 얻고, 가장 밀집한 곳 주변 적에게 마법 피해 ${j(t(220, 330, 500))}.`),
  },
  // elderwood
  {
    id: 'ew-toad-warrior', name: '늪두꺼비 전사', faction: 'elderwood', jobs: ['duelist'], cost: 1,
    hp: 104, range: 1, maxMana: 60, startMana: 10,
    skill: skill('혀 채찍', 'current', [{ kind: 'stun', ticks: t(20, 30, 40), area: { shape: 'target' } }],
      `대상을 ${j(t(20, 30, 40))}틱 동안 기절시킨다.`),
  },
  {
    id: 'ew-beetle-guard', name: '갑충 파수꾼', faction: 'elderwood', jobs: ['shieldbearer'], cost: 1,
    hp: 108, ad: 94, as: 94, range: 1, maxMana: 60, startMana: 10,
    skill: skill('껍질 굳히기', 'self', [{ kind: 'buff', stat: 'armor', amount: { base: t(25, 40, 60), scale: 'flat' }, ticks: 100, area: { shape: 'self' } }],
      `방어력이 {t0}틱 동안 ${j(t(25, 40, 60))} 오른다.`),
  },
  {
    // Bites: reach 2.
    id: 'ew-flytrap', name: '식인 덩굴', faction: 'elderwood', jobs: ['sage'], cost: 2,
    hp: 104, ad: 106, range: 2, maxMana: 80, startMana: 20,
    skill: skill('덩굴 물기', 'current', [
      { kind: 'damage', dmg: 'magic', amount: { base: t(130, 200, 300), scale: 'ap' }, area: { shape: 'target' } },
      { kind: 'stun', ticks: t(10, 15, 20), area: { shape: 'target' } },
    ], `대상에게 마법 피해 ${j(t(130, 200, 300))}를 주고 ${j(t(10, 15, 20))}틱 동안 기절시킨다.`),
  },
  {
    id: 'ew-moss-witch', name: '이끼 마녀', faction: 'elderwood', jobs: ['herbalist', 'bard'], cost: 3,
    hp: 94, range: 3, maxMana: 90, startMana: 10,
    skill: skill('이끼 포자', 'self', [{ kind: 'heal', amount: { base: t(100, 150, 230), scale: 'ap' }, area: { shape: 'allAllies' } }],
      `모든 아군을 ${j(t(100, 150, 230))}만큼 치유한다.`),
  },
  {
    // Melee commander, so the herbalist's reach is 1.
    id: 'ew-bear-forester', name: '곰 숲지기', faction: 'elderwood', jobs: ['commander', 'herbalist'], cost: 3,
    hp: 110, as: 92, range: 1, maxMana: 90, startMana: 10,
    skill: skill('숲의 포효', 'lowestHpAlly', [
      { kind: 'heal', amount: { base: t(200, 300, 450), scale: 'ap' }, area: { shape: 'target' } },
      { kind: 'buff', stat: 'ad', amount: { base: t(8, 12, 20), scale: 'flat' }, ticks: 100, area: { shape: 'allAllies' } },
    ], `체력이 가장 낮은 아군을 ${j(t(200, 300, 450))}만큼 치유하고, 모든 아군의 공격력이 {t1}틱 동안 ${j(t(8, 12, 20))} 오른다.`),
  },
  {
    id: 'ew-forest-wyvern', name: '숲 비룡', faction: 'elderwood', jobs: ['artillery'], cost: 4,
    hp: 96, ad: 104, range: 4, maxMana: 100, startMana: 20,
    skill: skill('숲불 숨결', 'densest', [{ kind: 'damage', dmg: 'magic', amount: { base: t(300, 450, 680), scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } }],
      `가장 밀집한 곳 주변 적에게 마법 피해 ${j(t(300, 450, 680))}.`),
  },
  // frostfang
  {
    id: 'ff-horned-axe', name: '뿔투구 도끼전사', faction: 'frostfang', jobs: ['berserker'], cost: 1,
    ad: 106, range: 1, maxMana: 60, startMana: 0,
    skill: skill('도끼 광란', 'self', [{ kind: 'buff', stat: 'asBp', amount: { base: t(2500, 3800, 5500), scale: 'flat' }, ticks: 80, area: { shape: 'self' } }],
      `{t0}틱 동안 공격 속도가 ${j(t(2500, 3800, 5500))}bp 오른다.`),
  },
  {
    id: 'ff-north-brawler', name: '북방 맨주먹꾼', faction: 'frostfang', jobs: ['duelist'], cost: 1,
    as: 108, range: 1, maxMana: 60, startMana: 10,
    skill: skill('연타 주먹', 'current', [
      { kind: 'damage', dmg: 'physical', amount: { base: t(12000, 18000, 27000), scale: 'adBp' }, area: { shape: 'target' } },
      { kind: 'stun', ticks: t(10, 15, 20), area: { shape: 'target' } },
    ], `대상에게 공격력의 ${j(pct(t(12000, 18000, 27000)))}%만큼 물리 피해를 주고 ${j(t(10, 15, 20))}틱 동안 기절시킨다.`),
  },
  {
    id: 'ff-snow-bear', name: '설원 큰곰', faction: 'frostfang', jobs: ['shieldbearer'], cost: 2,
    hp: 115, as: 90, range: 1, maxMana: 70, startMana: 10,
    skill: skill('곰의 일격', 'self', [
      { kind: 'shield', amount: { base: t(250, 380, 560), scale: 'flat' }, ticks: 100, area: { shape: 'self' } },
      { kind: 'damage', dmg: 'physical', amount: { base: t(8000, 12000, 18000), scale: 'adBp' }, area: { shape: 'radius', center: 'self', r: 1 } },
    ], `${j(t(250, 380, 560))}의 보호막을 {t0}틱 동안 얻고, 주변 적에게 공격력의 ${j(pct(t(8000, 12000, 18000)))}%만큼 물리 피해.`),
  },
  {
    // Bites: reach 2.
    id: 'ff-crystal-wolf', name: '수정갈기 늑대', faction: 'frostfang', jobs: ['sage'], cost: 2,
    hp: 96, as: 106, range: 2, maxMana: 80, startMana: 20,
    skill: skill('수정 울음', 'densest', [{ kind: 'damage', dmg: 'magic', amount: { base: t(140, 210, 320), scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } }],
      `가장 밀집한 곳 주변 적에게 마법 피해 ${j(t(140, 210, 320))}.`),
  },
  {
    id: 'ff-werewolf', name: '서리 늑대인간', faction: 'frostfang', jobs: ['blademaster'], cost: 3,
    hp: 102, ad: 104, as: 106, range: 1, maxMana: 90, startMana: 0,
    skill: skill('달빛 도약', 'current', [
      { kind: 'leap', to: 'behindTarget' },
      { kind: 'damage', dmg: 'physical', amount: { base: t(20000, 30000, 45000), scale: 'adBp' }, area: { shape: 'target' } },
    ], `대상 뒤로 뛰어넘어 공격력의 ${j(pct(t(20000, 30000, 45000)))}%만큼 물리 피해.`),
  },
  {
    id: 'ff-frost-troll', name: '서리 트롤', faction: 'frostfang', jobs: ['berserker', 'shieldbearer'], cost: 4,
    hp: 114, as: 90, range: 1, maxMana: 100, startMana: 20,
    skill: skill('얼음 내려치기', 'self', [
      { kind: 'shield', amount: { base: t(300, 450, 680), scale: 'flat' }, ticks: 120, area: { shape: 'self' } },
      { kind: 'stun', ticks: t(20, 30, 40), area: { shape: 'radius', center: 'self', r: 1 } },
    ], `${j(t(300, 450, 680))}의 보호막을 {t0}틱 동안 얻고, 주변 적을 ${j(t(20, 30, 40))}틱 동안 기절시킨다.`),
  },
  // backalley
  {
    id: 'ba-bouncer', name: '늙은 문지기', faction: 'backalley', jobs: ['shieldbearer'], cost: 1,
    hp: 108, as: 92, range: 1, maxMana: 60, startMana: 0,
    skill: skill('문 걸어 잠그기', 'self', [{ kind: 'shield', amount: { base: t(220, 330, 500), scale: 'flat' }, ticks: 120, area: { shape: 'self' } }],
      `${j(t(220, 330, 500))}의 보호막을 {t0}틱 동안 얻는다.`),
  },
  {
    id: 'ba-sewer-rat', name: '하수구 큰쥐', faction: 'backalley', jobs: ['blademaster'], cost: 1,
    hp: 96, as: 114, range: 1, maxMana: 60, startMana: 20,
    skill: skill('뒷덜미 물기', 'current', [
      { kind: 'leap', to: 'behindTarget' },
      { kind: 'damage', dmg: 'physical', amount: { base: t(14000, 21000, 31000), scale: 'adBp' }, area: { shape: 'target' } },
    ], `대상 뒤로 뛰어넘어 공격력의 ${j(pct(t(14000, 21000, 31000)))}%만큼 물리 피해.`),
  },
  {
    // Throws props: range 3.
    id: 'ba-jester', name: '야바위 광대', faction: 'backalley', jobs: ['bard'], cost: 2,
    hp: 96, range: 3, maxMana: 80, startMana: 30,
    skill: skill('야바위 판', 'self', [{ kind: 'mana', amount: t(12, 18, 26), area: { shape: 'allAllies' } }],
      `모든 아군의 마나를 ${j(t(12, 18, 26))} 채운다.`),
  },
  {
    id: 'ba-smuggler', name: '밀수꾼', faction: 'backalley', jobs: ['marksman'], cost: 2,
    range: 4, maxMana: 80, startMana: 10,
    skill: skill('숨겨둔 권총', 'farthest', [{ kind: 'damage', dmg: 'physical', amount: { base: t(22000, 33000, 50000), scale: 'adBp' }, area: { shape: 'target' } }],
      `가장 먼 적에게 공격력의 ${j(pct(t(22000, 33000, 50000)))}%만큼 물리 피해.`),
  },
  {
    id: 'ba-crow-fiend', name: '까마귀 괴수', faction: 'backalley', jobs: ['berserker'], cost: 3,
    hp: 98, ad: 106, as: 104, range: 1, maxMana: 90, startMana: 0,
    skill: skill('급강하', 'farthest', [
      { kind: 'leap', to: 'farthestEnemy' },
      { kind: 'damage', dmg: 'physical', amount: { base: t(26000, 39000, 58000), scale: 'adBp' }, area: { shape: 'target' } },
      { kind: 'stun', ticks: t(10, 15, 20), area: { shape: 'target' } },
    ], `가장 먼 적에게 내리꽂혀 공격력의 ${j(pct(t(26000, 39000, 58000)))}%만큼 물리 피해를 주고 ${j(t(10, 15, 20))}틱 동안 기절시킨다.`),
  },
  {
    id: 'ba-smuggler-boss', name: '밀수단 두목', faction: 'backalley', jobs: ['commander'], cost: 4,
    hp: 104, range: 1, maxMana: 100, startMana: 30,
    skill: skill('약탈 명령', 'self', [
      { kind: 'buff', stat: 'ad', amount: { base: t(15, 22, 35), scale: 'flat' }, ticks: 100, area: { shape: 'allAllies' } },
      { kind: 'shield', amount: { base: t(200, 300, 450), scale: 'flat' }, ticks: 120, area: { shape: 'allAllies' } },
    ], `모든 아군의 공격력이 {t0}틱 동안 ${j(t(15, 22, 35))} 오르고, ${j(t(200, 300, 450))}의 보호막을 {t1}틱 동안 얻는다.`),
  },
];

const pctOf = (base: number, p: number | undefined): number => Math.round((base * (p ?? 100)) / 100);

export const stage1Roster: UnitDef[] = rows.map((r) => {
  const front = r.jobs.some((job) => FRONT_JOBS.has(job));
  const [hp, ad] = CURVE[r.cost][front ? 'front' : 'back'];
  return {
    id: r.id,
    name: r.name,
    cost: r.cost,
    traits: [r.faction, ...r.jobs],
    role: front ? 'front' : 'back',
    stats: plainStats({
      hp: pctOf(hp, r.hp),
      ad: pctOf(ad, r.ad),
      armor: front ? 35 : 20,
      mr: front ? 35 : 20,
      asMilli: pctOf(front ? 650 : 750, r.as),
      range: r.range,
      maxMana: r.maxMana,
      startMana: r.startMana,
    }),
    skill: r.skill,
    kind: 'guest',
  };
});

export function stage1Content(): ContentDb {
  return buildContentDb({ ...baseContent, units: [...baseContent.units, ...stage1Roster] });
}
