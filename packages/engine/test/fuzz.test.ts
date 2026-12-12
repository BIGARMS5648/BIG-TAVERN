import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/apply';
import { createGame } from '../src/create';
import { stateHash } from '../src/hash';
import { playRandomGame } from '../src/testing/random-game';
import type { Action, CardDb, GameState } from '../src/types';
import { FIX_DB } from './fixtures';

/** 30-card deck cycling through every non-token, non-system card of the db. */
function fuzzDeck(db: CardDb): string[] {
  const pool = db.cards().filter((c) => !c.token && !c.id.startsWith('sys-')).map((c) => c.id);
  return Array.from({ length: 30 }, (_, i) => pool[i % pool.length] as string);
}

export function startOfRandomGame(seed: number, db: CardDb): GameState {
  const hero = db.heroes()[0]!.id;
  let s = createGame({ seed, decks: [fuzzDeck(db), fuzzDeck(db)], heroes: [hero, hero] }, db);
  for (const p of [0, 1] as const) s = applyAction(s, { t: 'mulligan', p, replace: [] }, db).state;
  return s;
}

/** A random game from `startOfRandomGame`; the invariant checks live in `src/testing/random-game.ts` (the simulator's fuzz runner uses them too). */
export function randomGame(seed: number, db: CardDb, maxActions = 3000): { actions: Action[]; final: GameState } {
  return playRandomGame(startOfRandomGame(seed, db), seed, db, maxActions);
}

describe('random games', () => {
  it('300 random games keep every invariant and end', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { final } = randomGame(seed, FIX_DB);
      expect(final.phase).toBe('over');
    }
  }, 120_000);
  it('replaying the same actions from the same seed gives the same hash', () => {
    const { actions, final } = randomGame(77, FIX_DB);
    let s = startOfRandomGame(77, FIX_DB); for (const a of actions) s = applyAction(s, a, FIX_DB).state;
    expect(stateHash(s)).toBe(stateHash(final));
  });
});
