import { makeDb } from '../src/db';
import type { CardDef, HeroDef } from '../src/types';

const minion = (id: string, cost: number, atk: number, hp: number): CardDef => ({
  id, name: id, faction: 'neutral', type: 'minion', rarity: 'common', cost, atk, hp,
});

export const FIX_CARDS: CardDef[] = [
  minion('t-vanilla-1-1', 1, 1, 1),
  minion('t-vanilla-3-3', 3, 3, 3),
  {
    id: 'tok-welcome', name: 'welcome', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, token: true,
    abilities: [{ on: 'cast', do: [{ k: 'tip', n: 1 }] }],
  },
  { id: 't-bolt', name: 'bolt', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', target: 'chooseAny', do: [{ k: 'damage', n: 2 }] }] },
  { id: 't-snipe', name: 'snipe', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 3 }] }] },
  { ...minion('t-healer', 2, 1, 1), abilities: [{ on: 'play', do: [{ k: 'heal', n: 3, to: 'friendlyHero' }] }] },
  { ...minion('t-summoner', 2, 1, 1), abilities: [{ on: 'play', do: [{ k: 'summon', card: 't-vanilla-1-1', n: 2 }] }] },
  { id: 't-drawer', name: 'drawer', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', do: [{ k: 'draw', n: 2 }] }] },
  { ...minion('t-buffer', 1, 1, 1), abilities: [{ on: 'play', target: 'chooseFriendlyMinion', do: [{ k: 'buff', atk: 2, hp: 2 }] }] },
  { id: 't-gift', name: 'gift', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'addToHand', card: 't-vanilla-1-1', n: 3 }] }] },
  { ...minion('t-sneak', 1, 1, 1), keywords: ['stealth'] },
  { id: 't-spell-summon', name: 't-spell-summon', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'summon', card: 't-vanilla-1-1', n: 2 }] }] },
  { id: 't-surge', name: 't-surge', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseFriendlyMinion', do: [{ k: 'buff', atk: 3, hp: 0, untilTurnEnd: true }] }] },
  { id: 't-rand', name: 't-rand', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'damage', n: 1, to: 'randomEnemyMinion' }] }] },
  { id: 't-smite', name: 't-smite', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseMinion', do: [{ k: 'destroy' }] }] },
  { id: 't-grant', name: 't-grant', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseFriendlyMinion', do: [{ k: 'grant', keyword: 'guard' }] }] },
  { id: 't-mend', name: 't-mend', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseMinion', do: [{ k: 'heal', n: 5 }] }] },
  { id: 't-double', name: 't-double', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 5 }, { k: 'damage', n: 5 }] }] },
  { ...minion('t-guard', 2, 2, 3), keywords: ['guard'] },
  { ...minion('t-shield', 2, 1, 2), keywords: ['shield'] },
  { ...minion('t-viper', 2, 1, 1), keywords: ['poison'] },
  { ...minion('t-leech', 2, 2, 2), keywords: ['lifesteal'] },
  { ...minion('t-rusher', 2, 2, 1), keywords: ['charge'] },
  { id: 't-frost', name: 't-frost', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'freeze' }] }] },
  { ...minion('t-popper', 1, 1, 1), abilities: [{ on: 'death', do: [{ k: 'summon', card: 't-vanilla-1-1', n: 2 }] }] },
  { id: 't-suicide', name: 't-suicide', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'damage', n: 30, to: 'friendlyHero' }, { k: 'heal', n: 30, to: 'friendlyHero' }] }] },
  { id: 't-purge', name: 't-purge', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'damage', n: 5, to: 'allEnemyMinions' }, { k: 'damage', n: 30, to: 'enemyHero' }] }] },
  { id: 't-nova', name: 't-nova', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'damage', n: 30, to: 'enemyHero' }, { k: 'damage', n: 30, to: 'friendlyHero' }] }] },
  { ...minion('t-echo', 1, 1, 1), abilities: [{ on: 'death', do: [{ k: 'summon', card: 't-echo' }, { k: 'damage', n: 1, to: 'allMinions' }] }] },
  { ...minion('t-death-summon', 2, 1, 1), abilities: [{ on: 'death', do: [{ k: 'summon', card: 't-vanilla-1-1' }] }] },
  { ...minion('t-ticker', 1, 0, 3), abilities: [{ on: 'turnStart', do: [{ k: 'damage', n: 1, to: 'enemyHero' }] }] },
  { id: 't-pit', name: 't-pit', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'enemyAttacks', abilities: [{ on: 'cast', do: [{ k: 'destroy', to: 'triggerSource' }] }] },
  { id: 't-ambush', name: 't-ambush', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'enemyPlaysMinion', abilities: [{ on: 'cast', do: [{ k: 'damage', n: 2, to: 'triggerSource' }] }] },
  { id: 't-ward', name: 't-ward', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'enemyCastsSpell', abilities: [{ on: 'cast', do: [{ k: 'armor', n: 3 }] }] },
  { id: 't-grave', name: 't-grave', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'friendlyMinionDies', abilities: [{ on: 'cast', do: [{ k: 'summon', card: 't-vanilla-3-3' }] }] },
  { id: 't-halt', name: 't-halt', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'enemyAttacks', abilities: [{ on: 'cast', do: [{ k: 'cancelAttack' }] }] },
  { id: 't-hero-pit', name: 't-hero-pit', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'enemyAttacksHero', abilities: [{ on: 'cast', do: [{ k: 'armor', n: 1 }] }] },
  { id: 't-burn', name: 't-burn', faction: 'neutral', type: 'trap', rarity: 'common', cost: 1, trap: 'enemyAttacks', abilities: [{ on: 'cast', do: [{ k: 'damage', n: 30, to: 'enemyHero' }] }] },
  { ...minion('t-tock', 1, 0, 3), abilities: [{ on: 'turnEnd', do: [{ k: 'damage', n: 1, to: 'enemyHero' }] }] },
  { id: 't-sweep', name: 't-sweep', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'damage', n: 5, to: 'allEnemyMinions' }] }] },
  { ...minion('t-frame', 2, 2, 2), tribe: 'machine', abilities: [{ on: 'complete', do: [{ k: 'damage', n: 3, to: 'allEnemies' }] }] },
  { id: 't-gear', name: 't-gear', faction: 'neutral', type: 'equipment', rarity: 'common', cost: 1, equip: { atk: 1, hp: 1, part: true } },
  { ...minion('t-spring', 3, 4, 4), tribe: 'machine', windup: 2, abilities: [{ on: 'wake', do: [{ k: 'damage', n: 2, to: 'enemyHero' }] }] },
  { id: 't-key', name: 't-key', faction: 'neutral', type: 'spell', rarity: 'common', cost: 1, abilities: [{ on: 'cast', target: 'chooseFriendlyMachine', do: [{ k: 'windDown', n: 2 }] }] },
  { ...minion('t-boiler', 2, 3, 3), tribe: 'machine', overheat: 2, abilities: [{ on: 'explode', do: [{ k: 'damage', n: 2, to: 'allEnemies' }] }] },
  { ...minion('t-cog', 1, 1, 1), tribe: 'machine' },
  { ...minion('t-bomb', 2, 3, 3), tribe: 'machine', overheat: 1, abilities: [{ on: 'explode', do: [{ k: 'damage', n: 30, to: 'friendlyHero' }] }] },
  { ...minion('t-bomb2', 2, 3, 3), tribe: 'machine', overheat: 1, abilities: [{ on: 'explode', do: [{ k: 'damage', n: 30, to: 'friendlyHero' }, { k: 'damage', n: 30, to: 'enemyHero' }] }] },
  { ...minion('t-chain', 2, 1, 3), tribe: 'machine', overheat: 1, abilities: [{ on: 'explode', do: [{ k: 'addHeat', n: 1, to: 'allOtherFriendlyMinions' }] }] },
  { id: 't-heater', name: 't-heater', faction: 'neutral', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', target: 'chooseFriendlyMachine', do: [{ k: 'addHeat', n: 1 }] }] },
  { ...minion('t-toaster', 2, 2, 2), faction: 'tavern', abilities: [{ on: 'play', if: { k: 'toast' }, do: [{ k: 'buff', atk: 1, hp: 1, to: 'allOtherFriendlyMinions' }] }] },
  { id: 't-tipper', name: 't-tipper', faction: 'tavern', type: 'spell', rarity: 'common', cost: 0, abilities: [{ on: 'cast', do: [{ k: 'tip', n: 2 }] }] },
  { ...minion('t-brawler', 2, 2, 4), faction: 'tavern', whileDamaged: { atk: 2, keywords: ['guard'] } },
  { ...minion('t-tribe-gate', 1, 1, 1), tribe: 'machine', abilities: [{ on: 'play', if: { k: 'tribeCount', tribe: 'machine', min: 2 }, do: [{ k: 'armor', n: 3 }] }] },
  { id: 't-vice', name: 't-vice', faction: 'neutral', type: 'equipment', rarity: 'common', cost: 0, equip: { atk: 0, hp: 0, part: true }, abilities: [{ on: 'attached', do: [{ k: 'damage', n: 5, to: 'host' }] }] },
];

export const FIX_HEROES: HeroDef[] = [
  { id: 't-hero', name: 'Test Hero', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'armor', n: 2 }] } },
];

export const FIX_DB = makeDb(FIX_CARDS, FIX_HEROES);
