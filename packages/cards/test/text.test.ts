import { describe, expect, it } from 'vitest';
import { makeDb } from '@big-tavern/engine';
import type { CardDef, HeroDef, TargetSpec, TrapTrigger } from '@big-tavern/engine';
import { ALL_CARDS, DB, HEROES, buildDb, renderCardText, renderHeroText } from '../src/index';

const base: CardDef = { id: 'test-card', name: '시험', faction: 'neutral', type: 'minion', rarity: 'common', cost: 1 };
const extras: CardDef[] = [
  { id: 'cog', name: '톱니 조각', faction: 'machine', type: 'spell', rarity: 'common', cost: 0 },
  { id: 'tok', name: '칼', faction: 'neutral', type: 'minion', rarity: 'common', cost: 0, token: true },
];
const db = makeDb(extras, []);
const render = (p: Partial<CardDef>): string => renderCardText({ ...base, ...p } as CardDef, db);
const cast = (on: 'cast' | 'play', effects: never[] | object[], target?: TargetSpec, extra: object = {}): string =>
  render({ type: on === 'cast' ? 'spell' : 'minion', abilities: [{ on, target, do: effects as never, ...extra }] });

describe('renderCardText', () => {
  it('renders keywords, mechanics, triggers and traps', () => {
    expect(render({ type: 'minion', keywords: ['guard', 'shield'] })).toBe('**막아서기**, **방패**');
    expect(render({ type: 'minion', windup: 2, abilities: [{ on: 'wake', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 4 }] }] }))
      .toBe('**태엽 2**\n**깨어날 때**: 적 손님 하나에게 피해 4를 줍니다.');
    expect(render({ type: 'equipment', equip: { atk: 1, hp: 2, part: true } })).toBe('**조립**: 기계에 붙이면 +1/+2');
    expect(render({ type: 'spell', abilities: [{ on: 'cast', do: [{ k: 'tip', n: 2 }] }] })).toBe('**팁 2**');
    expect(render({ type: 'trap', trap: 'enemyAttacks', abilities: [{ on: 'cast', target: 'triggerSource', do: [{ k: 'destroy' }] }] }))
      .toBe('**함정** 적 손님이 공격할 때: 그 손님을 파괴합니다.');
    expect(render({ type: 'minion', abilities: [{ on: 'play', if: { k: 'toast' }, target: 'allOtherFriendlyMinions', do: [{ k: 'buff', atk: 1, hp: 1 }] }] }))
      .toBe('**건배**: 내 다른 손님 모두에게 +1/+1을 줍니다.');
  });

  it('orders keywords in the fixed order regardless of input order', () => {
    expect(render({ keywords: ['lifesteal', 'stealth', 'poison', 'shield', 'charge', 'guard'] }))
      .toBe('**막아서기**, **급습**, **방패**, **맹독**, **은신**, **흡혈**');
  });

  it.each([
    ['play', '**등장**: '], ['death', '**퇴장**: '], ['turnStart', '내 턴이 시작될 때: '], ['turnEnd', '내 턴이 끝날 때: '],
    ['wake', '**깨어날 때**: '], ['explode', '**폭발**: '], ['complete', '**완성**: '],
  ] as const)('trigger label %s', (on, label) => {
    expect(render({ abilities: [{ on, do: [{ k: 'draw', n: 1 }] }] })).toBe(`${label}카드를 1장 뽑습니다.`);
  });

  it.each([
    ['enemyAttacks', '**함정** 적 손님이 공격할 때:'], ['enemyAttacksHero', '**함정** 적이 내 영웅을 공격할 때:'],
    ['enemyPlaysMinion', '**함정** 상대가 손님을 낼 때:'], ['enemyCastsSpell', '**함정** 상대가 주문을 쓴 뒤:'],
    ['friendlyMinionDies', '**함정** 내 손님이 죽을 때:'],
  ] as const satisfies readonly (readonly [TrapTrigger, string])[])('trap label %s', (trap, label) => {
    expect(render({ type: 'trap', trap, abilities: [{ on: 'cast', do: [{ k: 'cancelAttack' }] }] })).toBe(`${label} 그 공격을 취소합니다.`);
  });

  it.each([
    ['chooseEnemyMinion', '적 손님 하나를'], ['chooseMinion', '손님 하나를'], ['chooseAny', '대상 하나를'], ['chooseEnemy', '적 하나를'],
    ['chooseFriendlyMinion', '내 손님 하나를'], ['chooseFriendlyMachine', '내 기계 하나를'], ['allEnemyMinions', '적 손님 모두를'],
    ['allMinions', '모든 손님을'], ['allOtherFriendlyMinions', '내 다른 손님 모두를'], ['allEnemies', '모든 적을'], ['enemyHero', '적 영웅을'],
    ['friendlyHero', '내 영웅을'], ['randomEnemyMinion', '무작위 적 손님 하나를'], ['randomEnemy', '무작위 적 하나를'], ['self', '이 손님을'],
    ['host', '붙은 기계를'], ['triggerSource', '그 손님을'],
  ] as const satisfies readonly (readonly [TargetSpec, string])[])('target phrase %s', (t, phrase) => {
    expect(cast('cast', [{ k: 'freeze' }], t)).toBe(`${phrase} 얼립니다.`);
  });

  it('phrases every effect', () => {
    const t: TargetSpec = 'chooseEnemyMinion';
    expect(cast('cast', [{ k: 'damage', n: 3 }], t)).toBe('적 손님 하나에게 피해 3을 줍니다.');
    expect(cast('cast', [{ k: 'heal', n: 3 }], 'friendlyHero')).toBe('내 영웅의 체력을 3 회복합니다.');
    expect(cast('cast', [{ k: 'buff', atk: 2, hp: 3 }], 'self')).toBe('이 손님에게 +2/+3을 줍니다.');
    expect(cast('cast', [{ k: 'buff', atk: 2, hp: 0 }], 'self')).toBe('이 손님에게 +2/+0을 줍니다.');
    expect(cast('cast', [{ k: 'buff', atk: 3, hp: 3 }], 'self')).toBe('이 손님에게 +3/+3을 줍니다.');
    expect(cast('cast', [{ k: 'buff', atk: 2, hp: 4 }], 'self')).toBe('이 손님에게 +2/+4를 줍니다.');
    expect(cast('cast', [{ k: 'buff', atk: 2, hp: 0, untilTurnEnd: true }], 'self')).toBe('이 손님에게 이번 턴 동안 공격력 +2를 줍니다.');
    expect(cast('cast', [{ k: 'buff', atk: 3, hp: 0, untilTurnEnd: true }], 'self')).toBe('이 손님에게 이번 턴 동안 공격력 +3을 줍니다.');
    expect(cast('cast', [{ k: 'grant', keyword: 'guard' }], t)).toBe('적 손님 하나에게 **막아서기**를 줍니다.');
    expect(cast('cast', [{ k: 'grant', keyword: 'poison' }], 'self')).toBe('이 손님에게 **맹독**을 줍니다.');
    expect(cast('cast', [{ k: 'draw', n: 2 }])).toBe('카드를 2장 뽑습니다.');
    expect(cast('cast', [{ k: 'summon', card: 'tok' }])).toBe('칼을 소환합니다.');
    expect(cast('cast', [{ k: 'summon', card: 'tok', n: 1 }])).toBe('칼을 소환합니다.');
    expect(cast('cast', [{ k: 'summon', card: 'tok', n: 2 }])).toBe('칼 2개를 소환합니다.');
    expect(cast('cast', [{ k: 'destroy' }], t)).toBe('적 손님 하나를 파괴합니다.');
    expect(cast('cast', [{ k: 'freeze' }], 'enemyHero')).toBe('적 영웅을 얼립니다.');
    expect(cast('cast', [{ k: 'armor', n: 4 }])).toBe('방어도를 4 얻습니다.');
    expect(cast('cast', [{ k: 'tip', n: 3 }])).toBe('**팁 3**');
    expect(cast('cast', [{ k: 'windDown', n: 1 }], 'chooseFriendlyMachine')).toBe('내 기계 하나의 태엽을 1 줄입니다.');
    expect(cast('cast', [{ k: 'addHeat', n: 2 }], 'host')).toBe('붙은 기계의 열을 2 올립니다.');
    expect(cast('cast', [{ k: 'addToHand', card: 'cog' }])).toBe('톱니 조각을 손패에 넣습니다.');
    expect(cast('cast', [{ k: 'addToHand', card: 'cog', n: 2 }])).toBe('톱니 조각 2장을 손패에 넣습니다.');
    expect(cast('cast', [{ k: 'cancelAttack' }])).toBe('그 공격을 취소합니다.');
  });

  it('lets an effect override the ability target with `to`', () => {
    expect(cast('cast', [{ k: 'damage', n: 2, to: 'enemyHero' }, { k: 'heal', n: 2, to: 'friendlyHero' }], 'self'))
      .toBe('적 영웅에게 피해 2를 줍니다. 내 영웅의 체력을 2 회복합니다.');
    expect(cast('cast', [{ k: 'destroy', to: 'self' }])).toBe('이 손님을 파괴합니다.');
  });

  it('joins several effects of one ability with a space', () => {
    expect(cast('play', [{ k: 'damage', n: 1 }, { k: 'draw', n: 1 }], 'enemyHero')).toBe('**등장**: 적 영웅에게 피해 1을 줍니다. 카드를 1장 뽑습니다.');
  });

  it('reads per-amount damage and heal naturally', () => {
    expect(cast('cast', [{ k: 'damage', n: { per: 'friendlyMinions' } }], 'enemyHero')).toBe('적 영웅에게 내 손님 수만큼 피해를 줍니다.');
    expect(cast('cast', [{ k: 'damage', n: { per: 'partsOnHost', times: 2 } }], 'chooseEnemyMinion')).toBe('적 손님 하나에게 붙은 부품 수×2만큼 피해를 줍니다.');
    expect(cast('cast', [{ k: 'damage', n: { per: 'enemyMinions', plus: 1 } }], 'enemyHero')).toBe('적 영웅에게 적 손님 수+1만큼 피해를 줍니다.');
    expect(cast('cast', [{ k: 'damage', n: { per: 'friendlyMinions', times: 2, plus: 1 } }], 'enemyHero')).toBe('적 영웅에게 내 손님 수×2+1만큼 피해를 줍니다.');
    expect(cast('cast', [{ k: 'heal', n: { per: 'friendlyMinions', times: 2 } }], 'friendlyHero')).toBe('내 영웅의 체력을 내 손님 수×2만큼 회복합니다.');
  });

  it('keeps the sign of negative buffs', () => {
    expect(cast('cast', [{ k: 'buff', atk: -1, hp: 0 }], 'chooseEnemyMinion')).toBe('적 손님 하나에게 -1/+0을 줍니다.');
    expect(cast('cast', [{ k: 'buff', atk: -2, hp: -1 }], 'chooseEnemyMinion')).toBe('적 손님 하나에게 -2/-1을 줍니다.');
    expect(render({ type: 'equipment', equip: { atk: 2, hp: -1, part: true } })).toBe('**조립**: 기계에 붙이면 +2/-1');
  });

  it('renders toast on play and cast, and tribeCount conditions', () => {
    expect(cast('cast', [{ k: 'draw', n: 1 }], undefined, { if: { k: 'toast' } })).toBe('**건배**: 카드를 1장 뽑습니다.');
    expect(cast('play', [{ k: 'draw', n: 1 }], undefined, { if: { k: 'tribeCount', tribe: 'machine', min: 3 } }))
      .toBe('**등장**: 내 기계 손님이 3명 이상이면 카드를 1장 뽑습니다.');
    expect(cast('cast', [{ k: 'draw', n: 1 }], undefined, { if: { k: 'tribeCount', tribe: 'tavern', min: 2 } }))
      .toBe('내 단골 손님이 2명 이상이면 카드를 1장 뽑습니다.');
    expect(render({ abilities: [{ on: 'turnEnd', if: { k: 'tribeCount', tribe: 'machine', min: 1 }, do: [{ k: 'tip', n: 1 }] }] }))
      .toBe('내 턴이 끝날 때: 내 기계 손님이 1명 이상이면 **팁 1**');
  });

  it('renders tipsy with any subset of its parts', () => {
    expect(render({ whileDamaged: { atk: 2, keywords: ['guard', 'poison'] } })).toBe('**취기**: 피해를 입은 동안 공격력 +2, **막아서기**, **맹독**');
    expect(render({ whileDamaged: { atk: 3 } })).toBe('**취기**: 피해를 입은 동안 공격력 +3');
    expect(render({ whileDamaged: { keywords: ['guard'] } })).toBe('**취기**: 피해를 입은 동안 **막아서기**');
    expect(render({ whileDamaged: {} })).toBe('');
  });

  it('renders attached abilities after the part line without a label', () => {
    expect(render({
      type: 'equipment', equip: { atk: 1, hp: 1, part: true },
      abilities: [{ on: 'attached', target: 'host', do: [{ k: 'grant', keyword: 'charge' }] }],
    })).toBe('**조립**: 기계에 붙이면 +1/+1\n붙은 기계에게 **급습**을 줍니다.');
  });

  it('renders multiple lines in order: keywords, headers, abilities, tipsy', () => {
    expect(render({
      keywords: ['charge'], windup: 1, overheat: 3, whileDamaged: { atk: 1 },
      abilities: [{ on: 'death', do: [{ k: 'summon', card: 'tok', n: 2 }] }, { on: 'explode', do: [{ k: 'draw', n: 1 }] }],
    })).toBe([
      '**급습**', '**태엽 1**', '**과열 3**', '**퇴장**: 칼 2개를 소환합니다.', '**폭발**: 카드를 1장 뽑습니다.', '**취기**: 피해를 입은 동안 공격력 +1',
    ].join('\n'));
  });

  it('renders a minion with nothing to say as an empty string', () => {
    expect(render({})).toBe('');
  });

  it('throws naming the card id for anything it cannot phrase', () => {
    const bad = (p: Partial<CardDef>): void => { render({ id: 'bad-card', ...p }); };
    expect(() => bad({ abilities: [{ on: 'cast', do: [{ k: 'explode' } as never] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', target: 'nowhere' as never, do: [{ k: 'freeze' }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', do: [{ k: 'freeze', to: 'nowhere' as never }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', if: { k: 'moon' } as never, do: [{ k: 'draw', n: 1 }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'death', if: { k: 'toast' }, do: [{ k: 'draw', n: 1 }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', do: [{ k: 'damage', n: 1 }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', do: [{ k: 'draw', n: NaN }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', do: [{ k: 'summon', card: 'missing' }] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'cast', do: [] }] })).toThrow(/bad-card/);
    expect(() => bad({ abilities: [{ on: 'nope' as never, do: [{ k: 'draw', n: 1 }] }] })).toThrow(/bad-card/);
    expect(() => bad({ type: 'trap', trap: 'nope' as never, abilities: [{ on: 'cast', do: [{ k: 'cancelAttack' }] }] })).toThrow(/bad-card/);
  });
});

describe('renderHeroText', () => {
  it('renders a hero ability like a cast ability', () => {
    const h: HeroDef = { id: 'hero-x', name: '영웅', faction: 'machine', abilityCost: 2, ability: { on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 1 }] } };
    expect(renderHeroText(h, db)).toBe('적 손님 하나에게 피해 1을 줍니다.');
    const h2: HeroDef = { ...h, ability: { on: 'cast', do: [{ k: 'damage', n: 1 }] } };
    expect(() => renderHeroText(h2, db)).toThrow(/hero-x/);
  });
});

describe('buildDb', () => {
  it('fills every text from its data and keeps heroes', () => {
    const hero: HeroDef = { id: 'h1', name: '영웅', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'armor', n: 2 }] } };
    const built = buildDb([...extras, { ...base, id: 'g', keywords: ['guard'] }], [hero]);
    expect(built.card('g').text).toBe('**막아서기**');
    expect(built.card('cog').text).toBe('');
    expect(built.hero('h1')).toBe(hero);
  });
});

describe('every def renders cleanly', () => {
  const fullDb = makeDb([...extras, ...ALL_CARDS], []);
  const defs: CardDef[] = [
    ...extras,
    { ...base, keywords: ['guard', 'shield'] },
    { ...base, windup: 2, abilities: [{ on: 'wake', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 4 }] }] },
    { ...base, type: 'equipment', equip: { atk: 1, hp: 2, part: true } },
    { ...base, type: 'spell', abilities: [{ on: 'cast', do: [{ k: 'tip', n: 2 }] }] },
    { ...base, type: 'trap', trap: 'enemyAttacks', abilities: [{ on: 'cast', target: 'triggerSource', do: [{ k: 'destroy' }] }] },
    { ...base, abilities: [{ on: 'play', if: { k: 'toast' }, target: 'allOtherFriendlyMinions', do: [{ k: 'buff', atk: 1, hp: 1 }] }] },
    ...ALL_CARDS,
  ];
  const clean = (text: string): void => {
    expect(text).not.toMatch(/undefined|NaN|\[object/);
    for (const line of text === '' ? [] : text.split('\n')) expect(line.trim()).not.toBe('');
  };
  it.each(defs.map((d, i) => [i, d.id, d] as const))('def %i (%s)', (_i, _id, d) => {
    clean(renderCardText(d, fullDb));
  });
  it.each(HEROES.map((h) => [h.id, h] as const))('hero %s', (_id, h) => {
    clean(renderHeroText(h, DB));
  });
});
