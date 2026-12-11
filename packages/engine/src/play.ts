import { IllegalAction } from './apply';
import { summon, MAX_BOARD } from './effects';
import { attachPart, heatOthersOnPlay, MAX_PARTS } from './mechanics/machine';
import { resolveDeaths } from './deaths';
import { resolveAbility } from './triggers';
import { setTrap, springTraps } from './traps';
import { findMinion, heroEntity, isChooseSpec, isValidChoice, validChoices } from './targets';
import type { EffectCtx } from './targets';
import type { Ability, CardDb, EntityId, GameEvent, GameState, PlayerId, TargetSpec, Trigger } from './types';

/** The spec the player must pick for, if the ability has one. */
function chooseSpecOf(ability: Ability): TargetSpec | undefined {
  if (ability.target && isChooseSpec(ability.target)) return ability.target;
  for (const fx of ability.do) {
    if ('to' in fx && fx.to && isChooseSpec(fx.to)) return fx.to;
  }
  return undefined;
}

/**
 * Check the chosen target for the abilities that fire on `on`; returns it (or undefined).
 * `required` choices must be supplied and valid; optional ones are skipped when nothing is valid.
 */
function checkTarget(
  s: GameState, abilities: Ability[], on: Trigger, p: PlayerId, target: EntityId | undefined, required: boolean, db: CardDb,
): EntityId | undefined {
  const ctx: EffectCtx = { owner: p, source: null };
  for (const ab of abilities) {
    if (ab.on !== on) continue;
    const spec = chooseSpecOf(ab);
    if (!spec) continue;
    const options = validChoices(s, spec, ctx, db);
    if (options.length === 0) {
      if (required) throw new IllegalAction('no valid target');
      return undefined;
    }
    if (target === undefined || !isValidChoice(s, spec, ctx, target, db)) throw new IllegalAction('invalid target');
    return target;
  }
  return undefined;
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
  if (def.cost > pl.coins) throw new IllegalAction('not enough coins');
  const abilities = def.abilities ?? [];

  if (def.type === 'minion') {
    if (pl.board.length >= MAX_BOARD) throw new IllegalAction('board is full');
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
    const hosts = validChoices(s, 'chooseFriendlyMachine', { owner: p, source: null }, db)
      .filter((id) => (findMinion(s, id)?.parts.length ?? 0) < MAX_PARTS);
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
  if (pl.abilityUsedOnTurn === s.turn) throw new IllegalAction('hero ability already used');
  if (hero.abilityCost > pl.coins) throw new IllegalAction('not enough coins');
  const chosen = checkTarget(s, [hero.ability], hero.ability.on, p, target, true, db);
  pay(s, p, hero.abilityCost);
  pl.abilityUsedOnTurn = s.turn;
  resolveAbility(s, hero.ability, { owner: p, source: heroEntity(p), chosen }, events, db);
}
