// What players take home from battles: creep loot, backalley components and gearworks parts.
import type { TraitLevels } from '../battle/types';
import type { ContentDb } from '../content/types';
import type { Rng } from '../core/rng';
import {
  CREEP_LOOT_LATE_COMPONENTS,
  CREEP_LOOT_LATE_GOLD,
  CREEP_LOOT_LATE_STAGE,
  CREEP_LOOT_MID_GOLD,
  CREEP_LOOT_STAGE1,
} from '../rules';
import { addLoot } from './items';
import type { MatchState, PlayerState } from './types';

const GEARWORKS = 'gearworks';
const BACKALLEY = 'backalley';

/** A trait's param at a reached level (db.traits[trait].params[name][level]); throws when it is missing. */
function traitParam(db: ContentDb, trait: string, name: string, level: number): number {
  const def = Object.hasOwn(db.traits, trait) ? db.traits[trait] : undefined;
  const value = def?.params[name]?.[level];
  if (value === undefined) throw new Error(`trait ${trait} has no param ${name}[${level}]`);
  return value;
}

/** One component drawn uniformly from db.components with the match rng. */
function randomComponent(rng: Rng, db: ContentDb): string {
  if (db.components.length === 0) throw new Error('the content has no components');
  return rng.pick(db.components);
}

/** Creep loot per player for a creep round (stage 1 rounds 2-4, or round CREEP_ROUND later). */
function creepLoot(stage: number, round: number): { components: number; gold: number } {
  if (stage >= 2) {
    const gold = stage >= CREEP_LOOT_LATE_STAGE ? CREEP_LOOT_LATE_GOLD : CREEP_LOOT_MID_GOLD;
    return { components: CREEP_LOOT_LATE_COMPONENTS, gold };
  }
  const loot = CREEP_LOOT_STAGE1[round - 2];
  if (loot === undefined) throw new Error(`no creep loot for ${stage}-${round}`);
  return loot;
}

/** Gives every alive player, in seat order, the round's creep loot; components come from the match rng. */
export function grantCreepLoot(s: MatchState, rng: Rng, db: ContentDb): void {
  const loot = creepLoot(s.stage, s.round);
  for (const p of s.players) {
    if (!p.alive) continue;
    const ids: string[] = [];
    for (let i = 0; i < loot.components; i++) ids.push(randomComponent(rng, db));
    addLoot(p, ids, loot.gold, db);
  }
}

/** gearworks active on the player's own side: + partsPerBattle[level] gear parts. */
export function addGearParts(p: PlayerState, traits: TraitLevels, db: ContentDb): void {
  const level = traits[GEARWORKS];
  if (level !== undefined) p.gearParts += traitParam(db, GEARWORKS, 'partsPerBattle', level);
}

/** A PvP winner with backalley active rolls chance(lootBp[level]) for one component. */
export function rollBackalleyLoot(p: PlayerState, traits: TraitLevels, rng: Rng, db: ContentDb): void {
  const level = traits[BACKALLEY];
  if (level === undefined) return;
  if (rng.chance(traitParam(db, BACKALLEY, 'lootBp', level))) addLoot(p, [randomComponent(rng, db)], 0, db);
}
