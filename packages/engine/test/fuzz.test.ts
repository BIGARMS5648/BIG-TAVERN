import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/apply';
import { createGame } from '../src/create';
import { stateHash } from '../src/hash';
import { legalActions } from '../src/legal';
import { randInt } from '../src/rng';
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

function broken(s: GameState): string | null {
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

export function randomGame(seed: number, db: CardDb, maxActions = 3000): { actions: Action[]; final: GameState } {
  let s = startOfRandomGame(seed, db);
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
    const bad = broken(s);
    if (bad) fail(bad);
  }
  return { actions, final: s };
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
