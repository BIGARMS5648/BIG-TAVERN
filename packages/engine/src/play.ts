import { IllegalAction } from './apply';
import { summon, MAX_BOARD } from './effects';
import { attachPart, heatOthersOnPlay, MAX_PARTS } from './mechanics/machine';
import { resolveDeaths } from './deaths';
import { resolveAbility } from './triggers';
import { setTrap, springTraps, trapZoneFull } from './traps';
import { findMinion, heroEntity, isChooseSpec, validChoices } from './targets';
import type { Ability, CardDb, CardDef, CardRef, EntityId, GameEvent, GameState, PlayerId, TargetSpec, Trigger } from './types';

/** The spec the player must pick for, if the ability has one. */
function chooseSpecOf(ability: Ability): TargetSpec | undefined {
  if (ability.target && isChooseSpec(ability.target)) return ability.target;
  for (const fx of ability.do) {
    if ('to' in fx && fx.to && isChooseSpec(fx.to)) return fx.to;
  }
  return undefined;
}

/** The choose-spec the abilities of `on` ask for and its valid picks; null when no choice is asked. */
function choiceFor(s: GameState, abilities: Ability[], on: Trigger, p: PlayerId, db: CardDb): { spec: TargetSpec; options: EntityId[] } | null {
  for (const ab of abilities) {
    if (ab.on !== on) continue;
    const spec = chooseSpecOf(ab);
    if (spec) return { spec, options: validChoices(s, spec, { owner: p, source: null }, db) };
  }
  return null;
}

/**
 * Check the chosen target for the abilities that fire on `on`; returns it (or undefined).
 * `required` choices must be supplied and valid; optional ones are skipped when nothing is valid.
 */
function checkTarget(
  s: GameState, abilities: Ability[], on: Trigger, p: PlayerId, target: EntityId | undefined, required: boolean, db: CardDb,
): EntityId | undefined {
  const choice = choiceFor(s, abilities, on, p, db);
  if (!choice) return undefined;
  if (choice.options.length === 0) {
    if (required) throw new IllegalAction('no valid target');
    return undefined;
  }
  if (target === undefined || !choice.options.includes(target)) throw new IllegalAction('invalid target');
  return target;
}

/** Machines that can take another part. */
function partHosts(s: GameState, p: PlayerId, db: CardDb): EntityId[] {
  return validChoices(s, 'chooseFriendlyMachine', { owner: p, source: null }, db)
    .filter((id) => (findMinion(s, id)?.parts.length ?? 0) < MAX_PARTS);
}

/** Why p cannot pay for or place this card right now (coins, full board, full trap zone), or null. */
function playBlocker(s: GameState, p: PlayerId, def: CardDef): string | null {
  if (def.cost > s.players[p].coins) return 'not enough coins';
  if (def.type === 'minion' && s.players[p].board.length >= MAX_BOARD) return 'board is full';
  if (def.type === 'trap' && trapZoneFull(s, p)) return 'trap zone is full';
  return null;
}

/**
 * Every `target` value with which p may play the hand card `ref` right now (undefined = no target).
 * Empty when the card cannot be played. Mirrors playCard's validation.
 */
export function playTargets(s: GameState, p: PlayerId, ref: CardRef, db: CardDb): (EntityId | undefined)[] {
  const def = db.card(ref.cardId);
  if (playBlocker(s, p, def)) return [];
  const abilities = def.abilities ?? [];
  if (def.type === 'minion') {
    const choice = choiceFor(s, abilities, 'play', p, db);
    return choice && choice.options.length > 0 ? choice.options : [undefined];
  }
  if (def.type === 'spell') {
    const choice = choiceFor(s, abilities, 'cast', p, db);
    return !choice ? [undefined] : choice.options;
  }
  if (def.type === 'trap') return [undefined];
  if (def.type === 'equipment' && def.equip?.part) return partHosts(s, p, db);
  return [];
}

/** Why p cannot use the hero ability now (once per turn, then cost), or null. */
function heroAbilityBlocker(s: GameState, p: PlayerId, db: CardDb): string | null {
  const pl = s.players[p];
  if (pl.abilityUsedOnTurn === s.turn) return 'hero ability already used';
  if (db.hero(pl.heroId).abilityCost > pl.coins) return 'not enough coins';
  return null;
}

/** Every `target` value with which p may use the hero ability right now; empty when it cannot be used. */
export function heroAbilityTargets(s: GameState, p: PlayerId, db: CardDb): (EntityId | undefined)[] {
  const hero = db.hero(s.players[p].heroId);
  if (heroAbilityBlocker(s, p, db)) return [];
  const choice = choiceFor(s, [hero.ability], hero.ability.on, p, db);
  return !choice ? [undefined] : choice.options;
}

function pay(s: GameState, p: PlayerId, cost: number): void {
  s.players[p].coins -= cost;
}

export function playCard(
  s: GameState, p: PlayerId, cardEntity: EntityId, pos: number | undefined, target: EntityId | undefined,
  events: GameEvent[], db: CardDb,
): void {
  const pl = s.players[p];
  const idx = pl.hand.findIndex((c) => c.id === cardEntity);
  const ref = pl.hand[idx];
  if (!ref) throw new IllegalAction('card not in hand');
  const def = db.card(ref.cardId);
  const blocked = playBlocker(s, p, def);
  if (blocked) throw new IllegalAction(blocked);
  const abilities = def.abilities ?? [];

  if (def.type === 'minion') {
    const chosen = checkTarget(s, abilities, 'play', p, target, false, db);
    pay(s, p, def.cost);
    pl.hand.splice(idx, 1);
    events.push({ e: 'play', p, card: ref.id, cardId: ref.cardId });
    const at = Math.max(0, Math.min(pos ?? pl.board.length, pl.board.length));
    const id = summon(s, p, ref.cardId, at, events, db);
    if (id === null) return;
    for (const ab of abilities) {
      if (ab.on === 'play') resolveAbility(s, ab, { owner: p, source: id, host: id, chosen }, events, db);
    }
    if (def.tribe === 'machine') heatOthersOnPlay(s, p, id, events, db);
    resolveDeaths(s, events, db);
    const foe = (1 - p) as PlayerId;
    springTraps(s, foe, 'enemyPlaysMinion', { owner: foe, source: null, triggerSource: id }, events, db);
    resolveDeaths(s, events, db);
    return;
  }
  if (def.type === 'spell') {
    const chosen = checkTarget(s, abilities, 'cast', p, target, true, db);
    pay(s, p, def.cost);
    pl.hand.splice(idx, 1);
    events.push({ e: 'play', p, card: ref.id, cardId: ref.cardId });
    for (const ab of abilities) {
      if (ab.on === 'cast') resolveAbility(s, ab, { owner: p, source: null, chosen }, events, db);
    }
    resolveDeaths(s, events, db);
    const foe = (1 - p) as PlayerId;
    springTraps(s, foe, 'enemyCastsSpell', { owner: foe, source: null }, events, db);
    resolveDeaths(s, events, db);
    return;
  }
  if (def.type === 'trap') {
    setTrap(s, p, cardEntity, events, db);
    return;
  }
  if (def.type === 'equipment' && def.equip?.part) {
    const hosts = partHosts(s, p, db);
    if (target === undefined || !hosts.includes(target)) throw new IllegalAction('a part needs a machine with a free slot');
    pay(s, p, def.cost);
    pl.hand.splice(idx, 1);
    events.push({ e: 'play', p, card: ref.id, cardId: ref.cardId });
    attachPart(s, target, ref.cardId, events, db);
    resolveDeaths(s, events, db);
    return;
  }
  throw new IllegalAction(`cannot play a ${def.type}`);
}

export function useHeroAbility(s: GameState, p: PlayerId, target: EntityId | undefined, events: GameEvent[], db: CardDb): void {
  const pl = s.players[p];
  const hero = db.hero(pl.heroId);
  const blocked = heroAbilityBlocker(s, p, db);
  if (blocked) throw new IllegalAction(blocked);
  const chosen = checkTarget(s, [hero.ability], hero.ability.on, p, target, true, db);
  pay(s, p, hero.abilityCost);
  pl.abilityUsedOnTurn = s.turn;
  resolveAbility(s, hero.ability, { owner: p, source: heroEntity(p), chosen }, events, db);
}
