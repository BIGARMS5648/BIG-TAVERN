import type { TraitDef } from '@big-tavern/sim';

export const STAGE1_FACTIONS = ['gearworks', 'elderwood', 'frostfang', 'backalley'] as const;

const BP: number[] = [2, 4, 6];

function faction(id: string, name: string, text: string, params: Record<string, number[]> | null): TraitDef {
  return { id, name, kind: 'faction', breakpoints: [...BP], params: params ?? {}, text, implemented: params !== null };
}

function job(id: string, name: string, text: string, params: Record<string, number[]>): TraitDef {
  return { id, name, kind: 'job', breakpoints: [...BP], params, text, implemented: true };
}

export const traits: TraitDef[] = [
  faction(
    'gearworks',
    '톱니 공방',
    '시너지가 켜지면 상점에 없는 대작 기계가 함께 서고, 전투마다 부품 {partsPerBattle}개가 붙어 판이 끝날 때까지 한 유닛이 부품당 {partStepBp}bp씩 강해진다.',
    { partsPerBattle: [1, 2, 3], partStepBp: [800, 1000, 1200] },
  ),
  faction(
    'oathbound',
    '검은 서약',
    '아군이든 적이든 쓰러질 때마다 영혼이 모이고, 정해진 수가 차면 거대한 망령 기사가 일어난다.',
    null,
  ),
  faction(
    'frostfang',
    '서리 송곳니',
    '송곳니 손님이 공격할 때마다 대상에 서리가 쌓이고, {stacksToFreeze}겹이 되면 {freezeTicks}틱 동안 얼어붙는다. 언 적은 체력이 {shatterBp}bp 아래면 부서져 즉사한다.',
    { stacksToFreeze: [5, 4, 3], freezeTicks: [20, 30, 40], shatterBp: [1000, 1500, 2000] },
  ),
  faction(
    'dragonvault',
    '용의 금고',
    '쓰지 않고 쌓아 둔 코인이 많을수록 금고 손님이 강해진다.',
    null,
  ),
  faction(
    'starspire',
    '성좌 마탑',
    '마탑 손님을 별자리 모양으로 놓으면 주문이 강해지고, 주문이 쌓이면 유성이 떨어진다.',
    null,
  ),
  faction(
    'backalley',
    '뒷골목 노름판',
    '전투가 시작되면 적 후방으로 숨어든다. 이긴 전투마다 확률로 재료 아이템을 얻고, 공격 중 주사위가 터지면 공격력의 {diceBp}bp만큼 큰 피해를 주며 재료 확률은 {lootBp}bp가 된다.',
    { diceBp: [15000, 25000, 40000], lootBp: [2000, 3500, 5000] },
  ),
  faction(
    'stormfleet',
    '해일 함대',
    '몇 초마다 해일이 적이 가장 많은 줄을 휩쓸어 적을 뒤로 밀고 피해를 준다. 함대가 많을수록 파도가 커진다.',
    null,
  ),
  faction(
    'sunsanctum',
    '태양 성소',
    '처음 쓰러지는 아군 몇 명을 빛기둥 속에서 되살린다.',
    null,
  ),
  faction(
    'elderwood',
    '천년 숲',
    '숲 손님 옆 빈칸에 묘목이 자라 있다가, 전투가 시작되면 위력 {spiritPowerBp}bp의 나무 정령 {spirits}그루로 깨어나 함께 싸운다.',
    { spirits: [2, 3, 5], spiritPowerBp: [10000, 13000, 17000] },
  ),
  faction(
    'thunderpeak',
    '벼락 봉우리',
    '공격할 때마다 전기가 쌓이고, 가득 차면 번개가 적 사이를 연달아 튄다. 튈수록 다음 번개가 강해진다.',
    null,
  ),
  job(
    'shieldbearer',
    '방패지기',
    '전투가 시작되면 자신과 옆 칸 아군이 {shieldTicks}틱 동안 보호막 {shield}을 얻는다.',
    { shield: [180, 320, 520], shieldTicks: [160, 160, 160] },
  ),
  job(
    'duelist',
    '결투가',
    '공격을 받으면 {counterBp}bp 확률로 즉시 반격한다.',
    { counterBp: [2000, 3500, 5000] },
  ),
  job(
    'berserker',
    '광전사',
    '체력이 낮을수록 공격 속도와 흡혈이 오른다. 최대 공격 속도 {maxAsBp}bp, 최대 흡혈 {maxLifestealBp}bp.',
    { maxAsBp: [4000, 7000, 10000], maxLifestealBp: [1000, 2000, 3000] },
  ),
  job(
    'blademaster',
    '검객',
    '공격할 때마다 공격 속도가 {asPerAttackBp}bp씩 쌓인다. 최대 {maxStacks}겹.',
    { asPerAttackBp: [400, 700, 1000], maxStacks: [15, 15, 15] },
  ),
  job(
    'marksman',
    '명궁',
    '멀리 있는 적일수록 피해가 크다. 한 칸마다 {dmgPerHexBp}bp 증가.',
    { dmgPerHexBp: [600, 1000, 1500] },
  ),
  job(
    'artillery',
    '포병',
    '기본 공격이 주변 적에게도 튄다. 튄 피해는 {splashBp}bp.',
    { splashBp: [3000, 5000, 7500] },
  ),
  job(
    'sage',
    '현자',
    '스킬 피해가 커진다. 주문력 +{apBonus}.',
    { apBonus: [20, 40, 70] },
  ),
  job(
    'bard',
    '음유시인',
    '{pulseTicks}틱마다 아군의 마나를 {manaPerPulse}씩 채워 스킬을 더 자주 쓰게 한다.',
    { manaPerPulse: [4, 8, 12], pulseTicks: [60, 60, 60] },
  ),
  job(
    'herbalist',
    '약초꾼',
    '{pulseTicks}틱마다 아군을 {healPerPulse}만큼 치유한다. 맞은 적은 {healReduceTicks}틱 동안 치유를 {healReduceBp}bp 덜 받는다.',
    {
      healPerPulse: [60, 120, 200],
      pulseTicks: [80, 80, 80],
      healReduceBp: [3300, 5000, 5000],
      healReduceTicks: [100, 100, 100],
    },
  ),
  job(
    'commander',
    '지휘관',
    '같은 줄에 선 아군의 공격력을 {adBonusBp}bp 올린다.',
    { adBonusBp: [1500, 2500, 4000] },
  ),
];

/** Jobs that stand in the front line. */
export const FRONT_JOBS: ReadonlySet<string> = new Set(['shieldbearer', 'duelist', 'berserker', 'blademaster', 'commander']);
