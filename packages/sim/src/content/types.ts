import type { Hex } from '../core/hex';

export type Tri = [number, number, number];

export type Amount = { base: Tri; scale: 'flat' | 'ap' | 'adBp' };

export type Area =
  | { shape: 'target' }
  | { shape: 'self' }
  | { shape: 'radius'; center: 'target' | 'self'; r: number }
  | { shape: 'line'; length: number }
  | { shape: 'allAllies' };

export type EffectDef =
  | { kind: 'damage'; dmg: 'physical' | 'magic' | 'true'; amount: Amount; area: Area }
  | { kind: 'heal'; amount: Amount; area: Area }
  | { kind: 'shield'; amount: Amount; ticks: number; area: Area }
  | { kind: 'stun'; ticks: Tri; area: Area }
  | { kind: 'buff'; stat: 'ad' | 'asBp' | 'armor' | 'mr' | 'ap'; amount: Amount; ticks: number; area: Area }
  | { kind: 'leap'; to: 'farthestEnemy' | 'behindTarget' }
  | { kind: 'chain'; dmg: 'physical' | 'magic'; amount: Amount; bounces: Tri }
  | { kind: 'summon'; unitId: string; count: Tri }
  | { kind: 'mana'; amount: Tri; area: Area };

export type SkillDef = {
  name: string;
  target: 'current' | 'farthest' | 'lowestHpAlly' | 'self' | 'densest';
  effects: EffectDef[];
  text: string;
};

export type StatBlock = {
  hp: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  asMilli: number;
  range: number;
  maxMana: number;
  startMana: number;
  critBp: number;
  critDmgBp: number;
};

export type UnitDef = {
  id: string;
  name: string;
  cost: 1 | 2 | 3 | 4 | 5;
  traits: string[];
  role: 'front' | 'back';
  stats: StatBlock;
  skill: SkillDef;
  kind: 'guest' | 'summon' | 'creep';
};

export type TraitDef = {
  id: string;
  name: string;
  kind: 'faction' | 'job' | 'unique';
  breakpoints: number[];
  params: Record<string, number[]>;
  text: string;
  implemented: boolean;
};

export type ItemStats = Partial<{
  hp: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  asBp: number;
  startMana: number;
  critBp: number;
  critDmgBp: number;
}>;

export type ItemDef = {
  id: string;
  name: string;
  kind: 'component' | 'completed';
  from?: [string, string];
  stats: ItemStats;
  effect: string | null;
  text: string;
};

export type CreepTeam = {
  key: string;
  units: { unitId: string; local: Hex; star: 1 | 2 | 3 }[];
};

export type ContentInput = {
  units: UnitDef[];
  traits: TraitDef[];
  items: ItemDef[];
  creepTeams: CreepTeam[];
};

export type ContentDb = {
  units: Record<string, UnitDef>;
  traits: Record<string, TraitDef>;
  items: Record<string, ItemDef>;
  recipe: Record<string, string>;
  components: string[];
  guestsByCost: string[][];
  creepTeams: Record<string, CreepTeam>;
};
