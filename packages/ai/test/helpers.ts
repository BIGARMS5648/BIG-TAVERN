import { applyAction, createGame, legalActions, randInt } from '@big-tavern/engine';
import type { Action, GameState, PlayerId } from '@big-tavern/engine';
import { DB, STARTER_DECKS } from '@big-tavern/cards';

/**
 * A game between the two starter decks, a few turns in: the mulligan is finished (everyone keeps),
 * then 6–20 seeded random legal actions are applied (never `concede`). The seed also picks which
 * side plays which deck and who goes first. An action that would end the game is not applied, so
 * the result is always a running game in the main phase.
 */
export function randomMidGame(seed: number): GameState {
  const m = STARTER_DECKS['machine-starter'];
  const t = STARTER_DECKS['tavern-starter'];
  const [a, b] = seed % 2 === 0 ? [m, t] : [t, m];
  const first = (Math.floor(seed / 2) % 2) as PlayerId;
  let s = createGame({ seed, decks: [a.cards, b.cards], heroes: [a.hero, b.hero], first }, DB);
  for (const p of [0, 1] as const) s = applyAction(s, { t: 'mulligan', p, replace: [] }, DB).state;
  let rng = Math.imul(seed, 2654435761) >>> 0;
  const [extra, next] = randInt(rng, 15);
  rng = next;
  for (let i = 0; i < 6 + extra; i++) {
    const legal = legalActions(s, DB).filter((x) => x.t !== 'concede');
    const [k, r] = randInt(rng, legal.length);
    rng = r;
    const after = applyAction(s, legal[k] as Action, DB).state;
    if (after.phase === 'over') break;
    s = after;
  }
  return s;
}
