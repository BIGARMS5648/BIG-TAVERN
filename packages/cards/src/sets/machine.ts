import type { Archetype, CardDef, TrapTrigger } from '@big-tavern/engine';
import { COG } from '../tokens';

type Fields = Omit<CardDef, 'faction' | 'type' | 'tribe' | 'equip' | 'trap' | 'token' | 'text'> & { arch: Archetype };

/** A machine minion: it can take parts, and playing it heats your other machines. */
const machine = (d: Fields): CardDef => ({ ...d, faction: 'machine', type: 'minion', tribe: 'machine' });
/** A tinker is a person who builds machines, so a minion with no tribe. */
const tinker = (d: Fields): CardDef => ({ ...d, faction: 'machine', type: 'minion' });
const part = (d: Fields & { equip: { atk: number; hp: number } }): CardDef =>
  ({ ...d, faction: 'machine', type: 'equipment', equip: { ...d.equip, part: true } });
const spell = (d: Fields): CardDef => ({ ...d, faction: 'machine', type: 'spell' });
const trap = (d: Fields & { trap: TrapTrigger }): CardDef => ({ ...d, faction: 'machine', type: 'trap' });

/**
 * 조립 (build): put down a sturdy frame, bolt parts onto it turn after turn and finish it for a big
 * completion payoff. Shield and guard parts protect the investment; the drill rewards being the last part.
 */
const BUILD: CardDef[] = [
  machine({
    id: 'mc-prototype-one', name: '시제품 1호', arch: 'build', rarity: 'common', cost: 2, atk: 1, hp: 3,
    abilities: [{ on: 'complete', do: [{ k: 'draw', n: 2 }] }],
  }),
  machine({
    id: 'mc-crank-generator', name: '크랭크 발전기', arch: 'build', rarity: 'epic', cost: 4, atk: 2, hp: 5,
    abilities: [{ on: 'complete', target: 'allOtherFriendlyMinions', do: [{ k: 'buff', atk: 2, hp: 2 }] }],
  }),
  machine({
    id: 'mc-unfinished-masterwork', name: '미완의 강철 걸작', arch: 'build', rarity: 'legendary', cost: 5, atk: 2, hp: 7,
    abilities: [{ on: 'complete', target: 'allEnemyMinions', do: [{ k: 'destroy' }] }],
  }),
  part({
    id: 'mc-spyglass-lens', name: '망원 렌즈', arch: 'build', rarity: 'common', cost: 1, equip: { atk: 1, hp: 1 },
    abilities: [{ on: 'attached', do: [{ k: 'draw', n: 1 }] }],
  }),
  part({
    id: 'mc-copper-shield-plate', name: '구리 차폐판', arch: 'build', rarity: 'common', cost: 1, equip: { atk: 1, hp: 2 },
    abilities: [{ on: 'attached', target: 'host', do: [{ k: 'grant', keyword: 'shield' }] }],
  }),
  part({
    id: 'mc-spiral-drill', name: '나선 드릴', arch: 'build', rarity: 'rare', cost: 3, equip: { atk: 2, hp: 1 },
    abilities: [{ on: 'attached', target: 'randomEnemyMinion', do: [{ k: 'damage', n: { per: 'partsOnHost', times: 2 } }] }],
  }),
  part({
    id: 'mc-ironclad-hull', name: '철갑 외피', arch: 'build', rarity: 'rare', cost: 4, equip: { atk: 3, hp: 4 },
    abilities: [{ on: 'attached', target: 'host', do: [{ k: 'grant', keyword: 'guard' }] }],
  }),
  tinker({
    id: 'mc-wandering-inventor', name: '떠돌이 발명가', arch: 'build', rarity: 'rare', cost: 3, atk: 2, hp: 3,
    abilities: [{ on: 'play', do: [{ k: 'addToHand', card: 'mc-spiral-drill' }] }],
  }),
];

/**
 * 태엽 (windup): sleepers with strong wake effects hold the line (the sentry guards while asleep),
 * then wind-down cards wake them early; the clock tower wakes them all at once for a finishing swing.
 */
const WINDUP: CardDef[] = [
  machine({
    id: 'mc-desk-alarm-clock', name: '탁상 자명종', arch: 'windup', rarity: 'common', cost: 1, atk: 2, hp: 3, windup: 1,
    abilities: [{ on: 'wake', target: 'allOtherFriendlyMinions', do: [{ k: 'windDown', n: 1 }] }],
  }),
  machine({
    id: 'mc-sentry-automaton', name: '보초 자동인형', arch: 'windup', rarity: 'common', cost: 2, atk: 2, hp: 4, keywords: ['guard'], windup: 1,
  }),
  machine({
    id: 'mc-punchcard-calculator', name: '천공카드 계산기', arch: 'windup', rarity: 'rare', cost: 3, atk: 4, hp: 4, windup: 2,
    abilities: [{ on: 'wake', do: [{ k: 'draw', n: 2 }] }],
  }),
  machine({
    id: 'mc-brass-windup-knight', name: '놋쇠 태엽기사', arch: 'windup', rarity: 'epic', cost: 4, atk: 4, hp: 5, windup: 2,
    abilities: [{ on: 'wake', target: 'randomEnemyMinion', do: [{ k: 'damage', n: 4 }] }],
  }),
  machine({
    id: 'mc-pendulum-crusher', name: '시계추 파쇄기', arch: 'windup', rarity: 'rare', cost: 6, atk: 7, hp: 7, windup: 2,
    abilities: [{ on: 'wake', target: 'allEnemyMinions', do: [{ k: 'damage', n: 2 }] }],
  }),
  spell({
    id: 'mc-wind-the-spring', name: '태엽 감기', arch: 'windup', rarity: 'common', cost: 1,
    abilities: [{ on: 'cast', target: 'chooseFriendlyMachine', do: [{ k: 'windDown', n: 2 }, { k: 'draw', n: 1 }] }],
  }),
  tinker({
    id: 'mc-eccentric-clockmaker', name: '괴짜 시계공', arch: 'windup', rarity: 'rare', cost: 3, atk: 3, hp: 3,
    abilities: [{ on: 'play', target: 'chooseFriendlyMachine', do: [{ k: 'windDown', n: 2 }] }],
  }),
  machine({
    id: 'mc-dawn-clock-tower', name: '여명의 시계탑', arch: 'windup', rarity: 'legendary', cost: 6, atk: 4, hp: 5,
    abilities: [{
      on: 'play', target: 'allOtherFriendlyMinions',
      do: [{ k: 'windDown', n: 3 }, { k: 'buff', atk: 2, hp: 0, untilTurnEnd: true }],
    }],
  }),
];

/**
 * 과열 (overheat): heat machines are cheap bodies with a fuse. Every machine you play heats the others,
 * so you choose when they blow; the igniter chains explosions and the phoenix furnace rebuilds itself after each one.
 */
const OVERHEAT: CardDef[] = [
  machine({
    id: 'mc-little-boiler', name: '꼬마 보일러', arch: 'overheat', rarity: 'common', cost: 1, atk: 2, hp: 1, overheat: 2,
    abilities: [{ on: 'explode', target: 'randomEnemy', do: [{ k: 'damage', n: 2 }] }],
  }),
  machine({
    id: 'mc-cog-bomb', name: '톱니 폭탄', arch: 'overheat', rarity: 'rare', cost: 2, atk: 2, hp: 3, overheat: 2,
    abilities: [{ on: 'explode', do: [{ k: 'summon', card: COG, n: 2 }] }],
  }),
  machine({
    id: 'mc-chain-igniter', name: '연쇄 점화기', arch: 'overheat', rarity: 'epic', cost: 3, atk: 3, hp: 3, overheat: 2,
    abilities: [{
      on: 'explode',
      do: [{ k: 'damage', n: 1, to: 'allEnemyMinions' }, { k: 'addHeat', n: 1, to: 'allOtherFriendlyMinions' }],
    }],
  }),
  machine({
    id: 'mc-high-pressure-boiler', name: '고압 보일러', arch: 'overheat', rarity: 'epic', cost: 4, atk: 3, hp: 4, overheat: 3,
    abilities: [{ on: 'explode', target: 'allEnemies', do: [{ k: 'damage', n: 3 }] }],
  }),
  machine({
    id: 'mc-runaway-locomotive', name: '폭주 기관차', arch: 'overheat', rarity: 'common', cost: 5, atk: 7, hp: 6, overheat: 3,
  }),
  spell({
    id: 'mc-shovel-of-coal', name: '석탄 한 삽', arch: 'overheat', rarity: 'common', cost: 0,
    abilities: [{ on: 'cast', target: 'chooseFriendlyMachine', do: [{ k: 'addHeat', n: 2 }] }],
  }),
  trap({
    id: 'mc-burst-safety-valve', name: '안전밸브 파열', arch: 'overheat', rarity: 'rare', cost: 2, trap: 'enemyAttacks',
    abilities: [{ on: 'cast', do: [{ k: 'damage', n: 2, to: 'triggerSource' }, { k: 'addHeat', n: 1, to: 'allMinions' }] }],
  }),
  machine({
    id: 'mc-phoenix-furnace', name: '불사조 용광로', arch: 'overheat', rarity: 'legendary', cost: 6, atk: 5, hp: 6, overheat: 3,
    abilities: [{
      on: 'explode',
      do: [{ k: 'damage', n: 1, to: 'allEnemyMinions' }, { k: 'summon', card: 'mc-phoenix-furnace' }],
    }],
  }),
];

/** Core: the glue every machine deck uses (early machines, removal, draw, a defensive trap). */
const CORE: CardDef[] = [
  tinker({
    id: 'mc-steam-mender', name: '증기 수리공', arch: 'core', rarity: 'common', cost: 2, atk: 2, hp: 3,
    abilities: [{ on: 'play', target: 'chooseFriendlyMachine', do: [{ k: 'buff', atk: 1, hp: 1 }] }],
  }),
  machine({
    id: 'mc-auto-toolbox', name: '자동 공구함', arch: 'core', rarity: 'common', cost: 1, atk: 1, hp: 1,
    abilities: [{ on: 'play', do: [{ k: 'summon', card: COG }] }],
  }),
  spell({
    id: 'mc-rivet-gun-shot', name: '리벳총 사격', arch: 'core', rarity: 'common', cost: 2,
    abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 3 }] }],
  }),
  spell({
    id: 'mc-blueprint-bundle', name: '설계도 뭉치', arch: 'core', rarity: 'common', cost: 2,
    abilities: [
      { on: 'cast', do: [{ k: 'draw', n: 1 }] },
      { on: 'cast', if: { k: 'tribeCount', tribe: 'machine', min: 2 }, do: [{ k: 'draw', n: 1 }] },
    ],
  }),
  trap({
    id: 'mc-clamp-trap', name: '물림쇠 덫', arch: 'core', rarity: 'rare', cost: 2, trap: 'enemyAttacks',
    abilities: [{ on: 'cast', target: 'triggerSource', do: [{ k: 'freeze' }, { k: 'cancelAttack' }] }],
  }),
  spell({
    id: 'mc-joint-dismantling', name: '합동 해체', arch: 'core', rarity: 'epic', cost: 4,
    abilities: [{ on: 'cast', if: { k: 'tribeCount', tribe: 'machine', min: 3 }, target: 'chooseEnemyMinion', do: [{ k: 'destroy' }] }],
  }),
];

/** 톱니 공방: the machine theme group's first 30 cards. */
export const MACHINE: CardDef[] = [...BUILD, ...WINDUP, ...OVERHEAT, ...CORE];
