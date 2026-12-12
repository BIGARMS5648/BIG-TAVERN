import { applyAction } from '../apply';
import { legalActions } from '../legal';
import { randInt } from '../rng';
import type { Action, CardDb, GameState } from '../types';

/**
 * The first rule invariant `s` breaks, or null: both heroes at most 30 health, each board at most 7,
 * each trap zone at most 3, each hand at most 10, coins never negative, every minion with health
 * between 1 and its max, and the state survives a JSON round trip.
 */
export function brokenInvariant(s: GameState): string | null {
  if (JSON.stringify(s) !== JSON.stringify(JSON.parse(JSON.stringify(s)))) return 'state is not serialisable';
  for (const [i, pl] of s.players.entries()) {
    if (pl.hp > 30) return `hero ${i} health ${pl.hp} > 30`;
    if (pl.board.length > 7) return `board ${i} has ${pl.board.length} minions`;
    if (pl.traps.length > 3) return `trap zone ${i} has ${pl.traps.length} traps`;
    if (pl.hand.length > 10) return `hand ${i} has ${pl.hand.length} cards`;
    if (pl.coins < 0) return `coins ${i} are ${pl.coins}`;
    for (const m of pl.board) {
      if (m.hp < 1) return `minion ${m.id} (${m.cardId}) has hp ${m.hp}`;
      if (m.hp > m.maxHp) return `minion ${m.id} (${m.cardId}) has hp ${m.hp} > maxHp ${m.maxHp}`;
    }
  }
  return null;
}

/**
 * Plays uniformly random legal actions from `start` (picked with an rng seeded from `seed`, apart from
 * the game's) until the game is over. Throws, naming the seed and the action, when a running game has
 * no legal action, a listed action throws, an invariant breaks after an action, or the game is still
 * running after `maxActions` actions (fatigue guarantees an end).
 */
export function playRandomGame(start: GameState, seed: number, db: CardDb, maxActions = 3000): { actions: Action[]; final: GameState } {
  let s = start;
  let rng = (seed * 2654435761) >>> 0;
  const actions: Action[] = [];
  const fail = (what: string): never => {
    throw new Error(`seed ${seed}, action #${actions.length}: ${what} (last: ${JSON.stringify(actions[actions.length - 1])})`);
  };
  while (s.phase !== 'over') {
    if (actions.length >= maxActions) fail(`game did not end within ${maxActions} actions`);
    const legal = legalActions(s, db);
    if (legal.length === 0) fail('no legal action in a running game');
    const [i, next] = randInt(rng, legal.length);
    rng = next;
    const a = legal[i] as Action;
    actions.push(a);
    try {
      s = applyAction(s, a, db).state;
    } catch (e) {
      fail(`listed action threw: ${(e as Error).message}`);
    }
    const bad = brokenInvariant(s);
    if (bad) fail(bad);
  }
  return { actions, final: s };
}
