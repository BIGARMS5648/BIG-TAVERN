export type PlayerId = 0 | 1;
export type EntityId = number; // hero of player 0 is 1, of player 1 is 2; others from 3
export type FactionId = 'machine' | 'tavern' | 'undead' | 'beast' | 'arcane' | 'rogue';
export type CardType = 'minion' | 'spell' | 'trap' | 'equipment'; // machine parts (부품) are equipment with equip.part
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type Keyword = 'guard' | 'charge' | 'shield' | 'poison' | 'stealth' | 'lifesteal';
export type Tribe = 'machine' | 'tavern'; // grows with later theme groups
export type Archetype = 'build' | 'windup' | 'overheat' | 'toast' | 'tip' | 'tipsy' | 'core';
export type Trigger = 'play' | 'cast' | 'death' | 'turnStart' | 'turnEnd' | 'wake' | 'explode' | 'complete' | 'attached';
export type TrapTrigger = 'enemyAttacks' | 'enemyAttacksHero' | 'enemyPlaysMinion' | 'enemyCastsSpell' | 'friendlyMinionDies';
export type TargetSpec =
  | 'chooseAny' | 'chooseEnemy' | 'chooseMinion' | 'chooseEnemyMinion' | 'chooseFriendlyMinion' | 'chooseFriendlyMachine'
  | 'self' | 'host' | 'triggerSource' | 'enemyHero' | 'friendlyHero'
  | 'allEnemyMinions' | 'allMinions' | 'allOtherFriendlyMinions' | 'allEnemies' | 'randomEnemyMinion' | 'randomEnemy';
export type Amount = number | { per: 'friendlyMinions' | 'partsOnHost' | 'enemyMinions'; times?: number; plus?: number };
export type Condition = { k: 'toast' } | { k: 'tribeCount'; tribe: Tribe; min: number };
export type Effect =
  | { k: 'damage'; n: Amount; to?: TargetSpec }
  | { k: 'heal'; n: Amount; to?: TargetSpec }
  | { k: 'buff'; atk: number; hp: number; to?: TargetSpec; untilTurnEnd?: boolean }
  | { k: 'grant'; keyword: Keyword; to?: TargetSpec }
  | { k: 'draw'; n: number }
  | { k: 'summon'; card: string; n?: number }
  | { k: 'destroy'; to?: TargetSpec }
  | { k: 'freeze'; to?: TargetSpec }
  | { k: 'armor'; n: number }
  | { k: 'tip'; n: number }
  | { k: 'windDown'; n: number; to?: TargetSpec }
  | { k: 'addHeat'; n: number; to?: TargetSpec }
  | { k: 'addToHand'; card: string; n?: number }
  | { k: 'cancelAttack' };
export interface Ability { on: Trigger; if?: Condition; target?: TargetSpec; do: Effect[] }
export interface CardDef {
  id: string; name: string; faction: FactionId | 'neutral'; type: CardType; rarity: Rarity; cost: number;
  atk?: number; hp?: number; tribe?: Tribe; keywords?: Keyword[]; arch?: Archetype;
  windup?: number; overheat?: number;
  equip?: { atk: number; hp: number; part?: boolean }; // part: host must be a machine, counts toward the 3-part limit
  whileDamaged?: { atk?: number; keywords?: Keyword[] };
  trap?: TrapTrigger;
  abilities?: Ability[];
  token?: boolean;
  text?: string; // filled by the cards package, never authored
}
export interface HeroDef { id: string; name: string; faction: FactionId; abilityCost: 2; ability: Ability }
export interface CardDb { card(id: string): CardDef; hero(id: string): HeroDef; cards(): CardDef[]; heroes(): HeroDef[] }
export interface CardRef { id: EntityId; cardId: string }
export interface MinionState {
  id: EntityId; cardId: string; owner: PlayerId;
  atk: number; hp: number; maxHp: number; tempAtk: number;
  keywords: Keyword[]; attacksMade: number; playedOnTurn: number; frozenOnTurn: number | null;
  windup: number | null; heat: number | null; heatMax: number | null; parts: string[];
}
export interface TrapState { id: EntityId; cardId: string; setOnTurn: number }
export interface PlayerState {
  heroId: string; hp: number; armor: number; abilityUsedOnTurn: number | null;
  maxCoins: number; coins: number; debt: number; borrowedOnTurn: number | null;
  deck: CardRef[]; hand: CardRef[]; board: MinionState[]; traps: TrapState[]; graveyard: string[];
  fatigue: number; mulliganDone: boolean;
}
export interface GameState {
  rng: number; turn: number; active: PlayerId; first: PlayerId;
  phase: 'mulligan' | 'main' | 'over'; winner: PlayerId | 'draw' | null; nextId: EntityId;
  players: [PlayerState, PlayerState];
}
export type Action =
  | { t: 'mulligan'; p: PlayerId; replace: EntityId[] }
  | { t: 'play'; p: PlayerId; card: EntityId; pos?: number; target?: EntityId }
  | { t: 'attack'; p: PlayerId; attacker: EntityId; target: EntityId }
  | { t: 'heroAbility'; p: PlayerId; target?: EntityId }
  | { t: 'borrow'; p: PlayerId }
  | { t: 'endTurn'; p: PlayerId }
  | { t: 'concede'; p: PlayerId };
export type GameEvent =
  | { e: 'draw'; p: PlayerId; card: EntityId } | { e: 'gain'; p: PlayerId; card: EntityId } | { e: 'burn'; p: PlayerId; cardId: string } | { e: 'fatigue'; p: PlayerId; n: number }
  | { e: 'turnStart'; p: PlayerId; turn: number } | { e: 'turnEnd'; p: PlayerId }
  | { e: 'coins'; p: PlayerId; coins: number; maxCoins: number; debt: number }
  | { e: 'play'; p: PlayerId; card: EntityId; cardId: string }
  | { e: 'summon'; p: PlayerId; minion: EntityId; cardId: string; pos: number } | { e: 'summonFailed'; p: PlayerId; cardId: string }
  | { e: 'attack'; attacker: EntityId; target: EntityId }
  | { e: 'damage'; target: EntityId; n: number; source: EntityId | null } | { e: 'heal'; target: EntityId; n: number }
  | { e: 'shieldPop'; target: EntityId } | { e: 'buff'; target: EntityId; atk: number; hp: number } | { e: 'freeze'; target: EntityId }
  | { e: 'death'; minion: EntityId; cardId: string }
  | { e: 'trapSet'; p: PlayerId; trap: EntityId } | { e: 'trapSprung'; p: PlayerId; trap: EntityId; cardId: string }
  | { e: 'windTick'; minion: EntityId; windup: number } | { e: 'wake'; minion: EntityId }
  | { e: 'heat'; minion: EntityId; heat: number } | { e: 'explode'; minion: EntityId }
  | { e: 'attach'; minion: EntityId; partCardId: string } | { e: 'complete'; minion: EntityId }
  | { e: 'loopGuard' } | { e: 'gameOver'; winner: PlayerId | 'draw' };
export interface ActionResult { state: GameState; events: GameEvent[] }
export interface GameConfig { seed: number; decks: [string[], string[]]; heroes: [string, string]; first?: PlayerId }
