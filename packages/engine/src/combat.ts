import { IllegalAction } from './apply';
import { attackOf, dealDamage, hasKeyword } from './damage';
import { heroEntity, heroOwner, findMinion } from './targets';
import type { EffectCtx } from './targets';
import { addHeat } from './mechanics/machine';
import { resolveDeaths } from './deaths';
import { springTraps } from './traps';
import type { CardDb, EntityId, GameEvent, GameState, PlayerId } from './types';

/** Throws unless `attacker` may attack `target` for player p; returns nothing. */
function checkLegal(s: GameState, p: PlayerId, attackerId: EntityId, targetId: EntityId, db: CardDb): void {
  const attacker = s.players[p].board.find((m) => m.id === attackerId);
  if (!attacker) throw new IllegalAction('attacker is not your minion');
  if (attacker.windup !== null) throw new IllegalAction('attacker is still winding up');
  if (attacker.frozenOnTurn !== null) throw new IllegalAction('attacker is frozen');
  if (attacker.attacksMade > 0) throw new IllegalAction('already attacked this turn');
  if (attacker.playedOnTurn >= s.turn && !hasKeyword(s, attacker, 'charge', db)) throw new IllegalAction('minion was just played');

  const enemy = (1 - p) as PlayerId;
  const isHero = targetId === heroEntity(enemy);
  const targetMinion = s.players[enemy].board.find((m) => m.id === targetId && m.hp > 0);
  if (!isHero && !targetMinion) throw new IllegalAction('invalid attack target');
  if (targetMinion && hasKeyword(s, targetMinion, 'stealth', db)) throw new IllegalAction('target is stealthed');
  const guards = s.players[enemy].board.filter((m) => m.hp > 0 && hasKeyword(s, m, 'guard', db) && !hasKeyword(s, m, 'stealth', db));
  if (guards.length > 0 && !guards.some((g) => g.id === targetId)) throw new IllegalAction('a guard must be attacked first');
}

/** An attack by p's minion: legality, then the resolution order of the rules. Deaths resolve in applyAction. */
export function attack(s: GameState, p: PlayerId, attackerId: EntityId, targetId: EntityId, events: GameEvent[], db: CardDb): void {
  checkLegal(s, p, attackerId, targetId, db);
  events.push({ e: 'attack', attacker: attackerId, target: targetId });
  const foe = (1 - p) as PlayerId;
  const ctx: EffectCtx = { owner: foe, source: null, triggerSource: attackerId };
  const kinds = targetId === heroEntity(foe) ? (['enemyAttacks', 'enemyAttacksHero'] as const) : (['enemyAttacks'] as const);
  springTraps(s, foe, kinds, ctx, events, db);
  resolveDeaths(s, events, db);
  const attacker = findMinion(s, attackerId);
  if (s.phase === 'over') return;
  if (!attacker || ctx.cancelled) {
    if (attacker) attacker.attacksMade += 1; // the attack is still used
    return;
  }
  attacker.keywords = attacker.keywords.filter((k) => k !== 'stealth');
  const target = heroOwner(targetId) === null ? findMinion(s, targetId) : undefined;
  const fromAttacker = attackOf(attacker, db);
  const fromTarget = target ? attackOf(target, db) : 0; // a hero deals no damage back
  dealDamage(s, targetId, fromAttacker, attackerId, events, db);
  if (target) dealDamage(s, attackerId, fromTarget, targetId, events, db);
  attacker.attacksMade += 1;
  if (attacker.hp > 0) addHeat(s, attackerId, 1, events, db);
}
