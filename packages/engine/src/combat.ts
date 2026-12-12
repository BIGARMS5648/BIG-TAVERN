import { IllegalAction } from './apply';
import { attackOf, dealDamage, hasKeyword } from './damage';
import { heroEntity, heroOwner, findMinion } from './targets';
import type { EffectCtx } from './targets';
import { addHeat } from './mechanics/machine';
import { resolveDeaths } from './deaths';
import { springTraps } from './traps';
import type { CardDb, EntityId, GameEvent, GameState, PlayerId } from './types';

/** Why `attacker` may not attack `target` for player p, or null when the attack is legal. */
export function attackProblem(s: GameState, p: PlayerId, attackerId: EntityId, targetId: EntityId, db: CardDb): string | null {
  const attacker = s.players[p].board.find((m) => m.id === attackerId);
  if (!attacker) return 'attacker is not your minion';
  if (attacker.windup !== null) return 'attacker is still winding up';
  if (attacker.frozenOnTurn !== null) return 'attacker is frozen';
  if (attacker.attacksMade > 0) return 'already attacked this turn';
  if (attacker.playedOnTurn >= s.turn && !hasKeyword(s, attacker, 'charge', db)) return 'minion was just played';

  const enemy = (1 - p) as PlayerId;
  const isHero = targetId === heroEntity(enemy);
  const targetMinion = s.players[enemy].board.find((m) => m.id === targetId && m.hp > 0);
  if (!isHero && !targetMinion) return 'invalid attack target';
  if (targetMinion && hasKeyword(s, targetMinion, 'stealth', db)) return 'target is stealthed';
  const guards = s.players[enemy].board.filter((m) => m.hp > 0 && hasKeyword(s, m, 'guard', db) && !hasKeyword(s, m, 'stealth', db));
  if (guards.length > 0 && !guards.some((g) => g.id === targetId)) return 'a guard must be attacked first';
  return null;
}

/** An attack by p's minion: legality, then the resolution order of the rules. Deaths resolve in applyAction. */
export function attack(s: GameState, p: PlayerId, attackerId: EntityId, targetId: EntityId, events: GameEvent[], db: CardDb): void {
  const problem = attackProblem(s, p, attackerId, targetId, db);
  if (problem) throw new IllegalAction(problem);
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
