import { applyAction, legalActions } from '@big-tavern/engine';
import type { Action, CardDb, EntityId, GameState, PlayerId, PlayerView } from '@big-tavern/engine';
import { determinize } from './determinize';
import { evaluate } from './evaluate';

/** An action must beat ending the turn by more than this. */
const MIN_GAIN = 0.01;
/** Most attacks a focus-fire line may spend on one enemy minion, the first action included. */
const FOCUS_DEPTH = 3;

/** The best score one more action (not `endTurn`) reaches from `s`, or -Infinity when there is none. */
function bestNext(s: GameState, me: PlayerId, db: CardDb): number {
  let best = -Infinity;
  for (const a of legalActions(s, db)) {
    if (a.t === 'endTurn') continue;
    best = Math.max(best, evaluate(applyAction(s, a, db).state, me, db));
  }
  return best;
}

const alive = (s: GameState, id: EntityId): boolean => s.players.some((pl) => pl.board.some((m) => m.id === id));

/** The best score reached by attacking `target` again, up to `left` more attacks, or -Infinity when none is legal. */
function focusFire(s: GameState, target: EntityId, left: number, me: PlayerId, db: CardDb): number {
  let best = -Infinity;
  if (left <= 0) return best;
  for (const a of legalActions(s, db)) {
    if (a.t !== 'attack' || a.target !== target) continue;
    const after = applyAction(s, a, db).state;
    let score = evaluate(after, me, db);
    if (after.phase === 'main' && alive(after, target)) score = Math.max(score, focusFire(after, target, left - 1, me, db));
    best = Math.max(best, score);
  }
  return best;
}

/** The enemy minion `a` aimed at, when it is still standing afterwards. */
function survivingEnemyTarget(a: Action, after: GameState, me: PlayerId): EntityId | null {
  if ((a.t !== 'attack' && a.t !== 'play') || a.target === undefined) return null;
  const target = a.target;
  return after.players[(1 - me) as PlayerId].board.some((m) => m.id === target) ? target : null;
}

/**
 * Normal AI: greedy search on the determinized state. Every legal action but `endTurn` is applied and
 * scored; the best is taken if it beats ending the turn by more than MIN_GAIN. Two kinds of action
 * are worth more than the board right after them, so they are scored by the better of that and a
 * short follow-up:
 * - an action that leaves more coins than before (외상, a tip) is worth what those coins buy: its
 *   best next action;
 * - a hit on an enemy minion that survives is worth the kill it starts: the best line of further
 *   attacks on that minion (FOCUS_DEPTH attacks in all), which is how a guard too big for one attacker falls.
 */
export function chooseNormal(view: PlayerView, db: CardDb, seed: number): Action {
  const me = view.viewer;
  const s = determinize(view, db, seed);
  let best: Action = { t: 'endTurn', p: me };
  let bestScore = evaluate(s, me, db) + MIN_GAIN;
  for (const a of legalActions(s, db)) {
    if (a.t === 'endTurn') continue;
    const after = applyAction(s, a, db).state;
    let score = evaluate(after, me, db);
    if (after.phase === 'main') {
      if (after.players[me].coins > s.players[me].coins) score = Math.max(score, bestNext(after, me, db));
      const target = survivingEnemyTarget(a, after, me);
      if (target !== null) score = Math.max(score, focusFire(after, target, FOCUS_DEPTH - 1, me, db));
    }
    if (score > bestScore) {
      best = a;
      bestScore = score;
    }
  }
  return best;
}
