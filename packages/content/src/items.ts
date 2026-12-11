import type { ItemDef, ItemStats } from '@big-tavern/sim';

type StatKey = keyof ItemStats;

const STAT_LABEL: Record<StatKey, string> = {
  hp: '체력',
  ad: '공격력',
  ap: '주문력',
  armor: '방어력',
  mr: '마법 저항력',
  asBp: '공격 속도(bp)',
  startMana: '시작 마나',
  critBp: '치명타 확률(bp)',
  critDmgBp: '치명타 피해(bp)',
};

function statText(stats: ItemStats): string {
  const parts = (Object.keys(STAT_LABEL) as StatKey[])
    .filter((k) => stats[k] !== undefined)
    .map((k) => `${STAT_LABEL[k]} +${stats[k]}`);
  return `${parts.join(', ')}.`;
}

function component(id: string, name: string, stats: ItemStats): ItemDef {
  return { id, name, kind: 'component', stats, effect: null, text: statText(stats) };
}

// Component order doubles as the key letter order B S D C V K L G.
const comps = [
  component('iron-blade', '무쇠 칼날', { ad: 12 }),
  component('light-string', '가벼운 활시위', { asBp: 1200 }),
  component('star-dust', '별가루 주머니', { ap: 12 }),
  component('blue-cup', '푸른 술잔', { startMana: 15 }),
  component('plate-vest', '철판 조끼', { armor: 20 }),
  component('silver-cloak', '은실 망토', { mr: 20 }),
  component('thick-belt', '두툼한 허리띠', { hp: 150 }),
  component('gambler-glove', '노름꾼 장갑', { critBp: 1500 }),
];

const KEYS = ['B', 'S', 'D', 'C', 'V', 'K', 'L', 'G'] as const;
type Key = (typeof KEYS)[number];

function componentOf(k: Key): ItemDef {
  const c = comps[KEYS.indexOf(k)];
  if (c === undefined) throw new Error(`no component ${k}`);
  return c;
}

function addStats(a: ItemStats, b: ItemStats): ItemStats {
  const out: ItemStats = { ...a };
  for (const k of Object.keys(b) as StatKey[]) out[k] = (out[k] ?? 0) + (b[k] ?? 0);
  return out;
}

/** Component sum, plus `extra` (if any), as the completed item's stats. */
function sumStats(pair: string, extra: ItemStats): ItemStats {
  const a = componentOf(pair.charAt(0) as Key);
  const b = componentOf(pair.charAt(1) as Key);
  return addStats(addStats(a.stats, b.stats), extra);
}

function completed(pair: string, id: string, name: string, stats: ItemStats, effect: string | null, text: string): ItemDef {
  const a = componentOf(pair.charAt(0) as Key);
  const b = componentOf(pair.charAt(1) as Key);
  return { id, name, kind: 'completed', from: [a.id, b.id], stats, effect, text };
}

/** Stat-only item: each stat gains floor(20%) of the component sum. */
function statOnly(pair: string, id: string, name: string): ItemDef {
  const base = sumStats(pair, {});
  const extra: ItemStats = {};
  for (const k of Object.keys(base) as StatKey[]) extra[k] = Math.floor(((base[k] ?? 0) * 20) / 100);
  const stats = sumStats(pair, extra);
  return completed(pair, id, name, stats, null, statText(stats));
}

function effectItem(pair: string, id: string, name: string, extra: ItemStats, effect: string, text: string): ItemDef {
  return completed(pair, id, name, sumStats(pair, extra), effect, text);
}

const effectItems: ItemDef[] = [
  effectItem('BB', 'twin-greatsword', '양손 대검', { ad: 10 }, 'bonusAttackDamage', '공격력 +34. 기본 공격 피해가 1500bp 늘어난다.'),
  effectItem('BS', 'repeater-crossbow', '연발 석궁', {}, 'everyThirdDouble', '공격력 +12, 공격 속도 +1200bp. 세 번째 기본 공격마다 두 번 때린다.'),
  completed('BG', 'duel-dagger', '결투의 단검', sumStats('BG', { critDmgBp: 3000 }), null, '공격력 +12, 치명타 확률 +1500bp, 치명타 피해 +3000bp.'),
  effectItem('SS', 'whirlwind-bow', '회오리 활', { asBp: 1000 }, 'extraManaOnAttack', '공격 속도 +3400bp. 기본 공격마다 마나를 3 더 얻는다.'),
  completed('DD', 'archmage-hat', '대마법사 모자', sumStats('DD', { ap: 30 }), null, '주문력 +54.'),
  effectItem('DC', 'bottomless-cup', '마르지 않는 잔', {}, 'manaAfterCast', '주문력 +12, 시작 마나 +15. 스킬을 쓴 뒤 마나 15를 얻는다.'),
  effectItem('VV', 'spiked-mail', '못 박힌 사슬옷', {}, 'reflect', '방어력 +40. 기본 공격을 받으면 받은 피해(방어 전)의 2000bp를 마법 피해로 되돌린다.'),
  effectItem('VL', 'rampart-shield', '성벽 방패', {}, 'startShield', '방어력 +20, 체력 +150. 전투 시작 시 160틱 동안 보호막 300을 얻는다.'),
  effectItem('KK', 'shadow-cloak', '그림자 망토', {}, 'ccImmuneEarly', '마법 저항력 +40. 200틱까지 기절과 빙결에 걸리지 않는다.'),
  effectItem('LL', 'ox-hide-belt', '황소 가죽띠', {}, 'regen', '체력 +300. 20틱마다 최대 체력의 200bp를 회복한다.'),
  effectItem('GG', 'lucky-coin', '행운의 동전', {}, 'manaOnCrit', '치명타 확률 +3000bp. 치명타를 낼 때마다 마나 5를 얻는다.'),
  effectItem('BL', 'blood-hook', '피의 갈고리', {}, 'lifesteal', '공격력 +12, 체력 +150. 준 피해의 2000bp만큼 체력을 회복한다.'),
];

const statOnlyItems: ItemDef[] = [
  statOnly('BD', 'starlight-longsword', '별빛 장검'),
  statOnly('BC', 'tipsy-hatchet', '술잔 손도끼'),
  statOnly('BV', 'ironclad-sword', '무쇠 방패검'),
  statOnly('BK', 'silver-scabbard', '은실 검집'),
  statOnly('SD', 'shooting-star-bow', '별똥 활'),
  statOnly('SC', 'tipsy-quiver', '취한 화살통'),
  statOnly('SV', 'chain-bracelet', '사슬 팔찌'),
  statOnly('SK', 'wind-cloak', '바람 망토'),
  statOnly('SL', 'hunter-belt', '사냥꾼 허리띠'),
  statOnly('SG', 'nimble-glove', '날랜 장갑'),
  statOnly('DV', 'rune-armor', '룬 갑옷'),
  statOnly('DK', 'starstitch-cloak', '별 수놓은 망토'),
  statOnly('DL', 'mana-belt', '마력 허리띠'),
  statOnly('DG', 'fortune-glove', '점쟁이 장갑'),
  statOnly('CC', 'brimming-keg', '넘치는 술통'),
  statOnly('CV', 'cleric-chain', '성직자 사슬'),
  statOnly('CK', 'silver-chalice', '은빛 성배'),
  statOnly('CL', 'innkeeper-apron', '여관 앞치마'),
  statOnly('CG', 'drinker-ring', '술꾼의 반지'),
  statOnly('VK', 'guardian-cloak', '수호자 망토'),
  statOnly('VG', 'leather-wristband', '가죽 손목대'),
  statOnly('KL', 'pilgrim-belt', '순례자 허리띠'),
  statOnly('KG', 'shadow-glove', '그림자 장갑'),
  statOnly('LG', 'fighter-belt', '투사의 허리띠'),
];

export const items: ItemDef[] = [...comps, ...effectItems, ...statOnlyItems];
