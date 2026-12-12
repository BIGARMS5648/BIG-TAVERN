import type { Archetype, CardDef, TrapTrigger } from '@big-tavern/engine';

type Fields = Omit<CardDef, 'faction' | 'type' | 'tribe' | 'equip' | 'trap' | 'token' | 'text'> & { arch: Archetype };

/** A regular (단골): every tavern minion, whatever trade they follow, belongs to the house. */
const regular = (d: Fields): CardDef => ({ ...d, faction: 'tavern', type: 'minion', tribe: 'tavern' });
const spell = (d: Fields): CardDef => ({ ...d, faction: 'tavern', type: 'spell' });
const trap = (d: Fields & { trap: TrapTrigger }): CardDef => ({ ...d, faction: 'tavern', type: 'trap' });

/**
 * 건배 (toast): fill the hall with cheap regulars and the cards that bring company (the twin brewers,
 * the head cook's pot boys); once three or more stand together, every toast card pays out — a draw, a
 * team-wide buff, a guard, a second round of the chorus. The table-pounding giant ends it, hitting every
 * enemy minion once per friendly one. Tips (팁) let you put down several regulars in one turn, and the
 * bard's +1/+1 keeps bloodied tipsy regulars alive.
 */
const TOAST: CardDef[] = [
  regular({
    id: 'tv-pot-boy', name: '잔심부름 소년', arch: 'toast', rarity: 'common', cost: 1, atk: 1, hp: 2,
    abilities: [{ on: 'play', if: { k: 'toast' }, target: 'allOtherFriendlyMinions', do: [{ k: 'buff', atk: 1, hp: 0, untilTurnEnd: true }] }],
  }),
  regular({
    id: 'tv-twin-brewers', name: '쌍둥이 양조사', arch: 'toast', rarity: 'rare', cost: 2, atk: 1, hp: 2,
    abilities: [{ on: 'play', do: [{ k: 'summon', card: 'tv-twin-brewers' }] }],
  }),
  regular({
    id: 'tv-busy-barmaid', name: '바쁜 여급', arch: 'toast', rarity: 'common', cost: 2, atk: 3, hp: 2,
    abilities: [{ on: 'play', if: { k: 'toast' }, do: [{ k: 'draw', n: 1 }] }],
  }),
  regular({
    id: 'tv-wandering-bard', name: '떠돌이 음유시인', arch: 'toast', rarity: 'common', cost: 3, atk: 2, hp: 3,
    abilities: [{ on: 'play', if: { k: 'toast' }, target: 'allOtherFriendlyMinions', do: [{ k: 'buff', atk: 1, hp: 1 }] }],
  }),
  spell({
    id: 'tv-tavern-chorus', name: '선술집 합창', arch: 'toast', rarity: 'rare', cost: 3,
    abilities: [
      { on: 'cast', target: 'allEnemyMinions', do: [{ k: 'damage', n: 1 }] },
      { on: 'cast', if: { k: 'toast' }, target: 'allEnemyMinions', do: [{ k: 'damage', n: 1 }] },
    ],
  }),
  regular({
    id: 'tv-veteran-mercenary', name: '늙은 용병', arch: 'toast', rarity: 'common', cost: 4, atk: 4, hp: 4,
    abilities: [{ on: 'play', if: { k: 'toast' }, target: 'self', do: [{ k: 'buff', atk: 1, hp: 1 }, { k: 'grant', keyword: 'guard' }] }],
  }),
  regular({
    id: 'tv-head-cook', name: '주방장', arch: 'toast', rarity: 'epic', cost: 5, atk: 3, hp: 4,
    abilities: [{ on: 'play', do: [{ k: 'summon', card: 'tv-pot-boy', n: 2 }] }],
  }),
  regular({
    id: 'tv-table-pounding-giant', name: '탁자 치는 거인', arch: 'toast', rarity: 'legendary', cost: 7, atk: 5, hp: 6,
    abilities: [{ on: 'play', if: { k: 'toast' }, target: 'allEnemyMinions', do: [{ k: 'damage', n: { per: 'friendlyMinions' } }] }],
  }),
];

/**
 * 팁 (tip): coins that only last this turn. Tip jars, bets and big spenders put extra coins in the till,
 * together with 외상 (borrowing), so you can hire an expensive guest turns early or play two cards in one
 * turn; the ledger noble tips every turn while it lives. Payoffs need a crowd or a big turn: the debt
 * collector hits once per friendly minion, the mercenary captain gives everyone played this turn 급습,
 * and the disguised dragon is the guest a full till pays for. The tip jar draws with a toast, and the
 * arm-wrestling bet bloodies your own regular, which sets off 취기.
 */
const TIP: CardDef[] = [
  spell({
    id: 'tv-tip-jar', name: '팁 항아리', arch: 'tip', rarity: 'common', cost: 0,
    abilities: [
      { on: 'cast', do: [{ k: 'tip', n: 1 }] },
      { on: 'cast', if: { k: 'toast' }, do: [{ k: 'draw', n: 1 }] },
    ],
  }),
  spell({
    id: 'tv-arm-wrestling-bet', name: '팔씨름 내기', arch: 'tip', rarity: 'common', cost: 1,
    abilities: [{ on: 'cast', target: 'chooseFriendlyMinion', do: [{ k: 'damage', n: 1 }, { k: 'tip', n: 2 }] }],
  }),
  regular({
    id: 'tv-pack-peddler', name: '봇짐 행상', arch: 'tip', rarity: 'common', cost: 3, atk: 3, hp: 3,
    abilities: [{ on: 'play', do: [{ k: 'addToHand', card: 'tv-tip-jar' }] }],
  }),
  regular({
    id: 'tv-high-roller', name: '큰손 노름꾼', arch: 'tip', rarity: 'rare', cost: 4, atk: 3, hp: 4,
    abilities: [{ on: 'play', do: [{ k: 'tip', n: 2 }] }],
  }),
  regular({
    id: 'tv-ledger-noble', name: '장부 든 몰락 귀족', arch: 'tip', rarity: 'epic', cost: 4, atk: 2, hp: 4,
    abilities: [{ on: 'turnStart', do: [{ k: 'tip', n: 1 }] }],
  }),
  regular({
    id: 'tv-debt-collector', name: '외상 수금원', arch: 'tip', rarity: 'rare', cost: 5, atk: 4, hp: 4,
    abilities: [{ on: 'play', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: { per: 'friendlyMinions' } }] }],
  }),
  regular({
    id: 'tv-mercenary-captain', name: '용병단장', arch: 'tip', rarity: 'epic', cost: 6, atk: 5, hp: 5,
    abilities: [{ on: 'play', target: 'allOtherFriendlyMinions', do: [{ k: 'grant', keyword: 'charge' }] }],
  }),
  regular({
    id: 'tv-disguised-dragon', name: '나그네로 변장한 용', arch: 'tip', rarity: 'legendary', cost: 9, atk: 7, hp: 7,
    abilities: [{ on: 'play', target: 'allEnemies', do: [{ k: 'damage', n: 3 }] }],
  }),
];

/**
 * 취기 (tipsy): regulars that hit harder (or gain 맹독, 급습, 흡혈) once they are hurt. The brawl, the
 * firewater sailor, the flying chair and the brawl king damage your own minions on purpose; the sailor's
 * +1/+1 afterwards keeps them hurt without losing health. The tavern hero's +2 attack lets a tipsy
 * regular trade and come back damaged, and the bard's toast buff helps them survive the next brawl.
 */
const TIPSY: CardDef[] = [
  regular({
    id: 'tv-angry-drunk', name: '성난 술꾼', arch: 'tipsy', rarity: 'common', cost: 1, atk: 1, hp: 3,
    whileDamaged: { atk: 2 },
  }),
  regular({
    id: 'tv-snake-wine-hunter', name: '뱀술 마신 사냥꾼', arch: 'tipsy', rarity: 'rare', cost: 2, atk: 2, hp: 2,
    whileDamaged: { keywords: ['poison'] },
  }),
  spell({
    id: 'tv-bar-brawl', name: '술집 난투', arch: 'tipsy', rarity: 'common', cost: 2,
    abilities: [{ on: 'cast', do: [{ k: 'damage', n: 1, to: 'allMinions' }, { k: 'draw', n: 1 }] }],
  }),
  trap({
    id: 'tv-flying-chair', name: '날아드는 의자', arch: 'tipsy', rarity: 'rare', cost: 2, trap: 'enemyAttacks',
    abilities: [{ on: 'cast', target: 'allMinions', do: [{ k: 'damage', n: 1 }] }],
  }),
  regular({
    id: 'tv-bloody-nosed-brawler', name: '코피 터진 싸움꾼', arch: 'tipsy', rarity: 'common', cost: 3, atk: 3, hp: 4,
    whileDamaged: { atk: 1, keywords: ['charge'] },
    abilities: [{ on: 'play', target: 'self', do: [{ k: 'damage', n: 1 }] }],
  }),
  regular({
    id: 'tv-firewater-sailor', name: '화주 돌리는 뱃사람', arch: 'tipsy', rarity: 'epic', cost: 3, atk: 2, hp: 3,
    abilities: [{ on: 'play', target: 'allOtherFriendlyMinions', do: [{ k: 'damage', n: 1 }, { k: 'buff', atk: 1, hp: 1 }] }],
  }),
  regular({
    id: 'tv-bandaged-pit-fighter', name: '붕대 감은 투기장 투사', arch: 'tipsy', rarity: 'rare', cost: 4, atk: 3, hp: 6,
    whileDamaged: { atk: 2, keywords: ['lifesteal'] },
  }),
  regular({
    id: 'tv-one-eyed-brawl-king', name: '외눈박이 난투왕', arch: 'tipsy', rarity: 'legendary', cost: 6, atk: 4, hp: 8,
    whileDamaged: { atk: 3 },
    abilities: [{ on: 'turnEnd', target: 'allMinions', do: [{ k: 'damage', n: 1 }] }],
  }),
];

/** Core: the glue every tavern deck uses (flexible removal, draw, a guard, a trap, a regular who keeps coming back). */
const CORE: CardDef[] = [
  spell({
    id: 'tv-mug-toss', name: '술잔 던지기', arch: 'core', rarity: 'common', cost: 1,
    abilities: [{ on: 'cast', target: 'chooseMinion', do: [{ k: 'damage', n: 2 }] }],
  }),
  regular({
    id: 'tv-old-storyteller', name: '이야기꾼 노인', arch: 'core', rarity: 'common', cost: 2, atk: 1, hp: 2,
    abilities: [{ on: 'play', do: [{ k: 'draw', n: 1 }] }],
  }),
  regular({
    id: 'tv-stubborn-regular', name: '고집불통 단골', arch: 'core', rarity: 'epic', cost: 2, atk: 2, hp: 1,
    abilities: [{ on: 'death', do: [{ k: 'addToHand', card: 'tv-stubborn-regular' }] }],
  }),
  trap({
    id: 'tv-cellar-trapdoor', name: '지하실 뚜껑문', arch: 'core', rarity: 'rare', cost: 2, trap: 'enemyPlaysMinion',
    abilities: [{ on: 'cast', target: 'triggerSource', do: [{ k: 'damage', n: 3 }] }],
  }),
  regular({
    id: 'tv-tavern-bouncer', name: '선술집 문지기', arch: 'core', rarity: 'common', cost: 3, atk: 2, hp: 5, keywords: ['guard'],
    abilities: [{ on: 'turnEnd', target: 'self', do: [{ k: 'heal', n: 2 }] }],
  }),
  regular({
    id: 'tv-tankard-juggler', name: '술잔 저글러', arch: 'core', rarity: 'rare', cost: 4, atk: 3, hp: 3,
    abilities: [{ on: 'play', do: [{ k: 'addToHand', card: 'tv-mug-toss', n: 2 }] }],
  }),
];

/** 선술집 단골: the tavern theme group's first 30 cards. */
export const TAVERN: CardDef[] = [...TOAST, ...TIP, ...TIPSY, ...CORE];
