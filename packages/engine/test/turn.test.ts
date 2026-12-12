import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/index';
import { addToHand } from '../src/turn';
import type { GameEvent } from '../src/types';
import { scenario } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

describe('turn cycle', () => {
  it('grows coins by one per own turn up to 10 and drops unspent coins', () => {
    let s = scenario(FIX_DB, { turn: 1, active: 0 }).coins(0, 0, 0).coins(1, 0, 0).deck(0, Array(20).fill('t-vanilla-1-1')).deck(1, Array(20).fill('t-vanilla-1-1')).build();
    const maxes: number[] = [];
    for (let i = 0; i < 24; i++) { s = applyAction(s, { t: 'endTurn', p: s.active }, FIX_DB).state; if (s.active === 0) maxes.push(s.players[0].maxCoins); }
    expect(maxes.slice(0, 4)).toEqual([1, 2, 3, 4]); expect(Math.max(...maxes)).toBe(10); expect(s.players[0].coins).toBe(s.players[0].maxCoins);
  });
  it('borrow gives a coin now and one fewer next turn, once per turn, own turn only', () => {
    let s = scenario(FIX_DB, { active: 0 }).coins(0, 3, 3).deck(0, ['t-vanilla-1-1', 't-vanilla-1-1']).deck(1, ['t-vanilla-1-1']).build();
    s = applyAction(s, { t: 'borrow', p: 0 }, FIX_DB).state;
    expect(s.players[0].coins).toBe(4); expect(s.players[0].debt).toBe(1);
    expect(() => applyAction(s, { t: 'borrow', p: 0 }, FIX_DB)).toThrow(IllegalAction);
    expect(() => applyAction(s, { t: 'borrow', p: 1 }, FIX_DB)).toThrow(IllegalAction);
    s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
    expect(s.players[0].maxCoins).toBe(4); expect(s.players[0].coins).toBe(3); expect(s.players[0].debt).toBe(0);
  });
  it('draws one at turn start and burns when the hand holds 10', () => {
    const s = scenario(FIX_DB, { active: 1 }).hand(0, Array(10).fill('t-vanilla-1-1')).deck(0, ['t-vanilla-3-3']).deck(1, ['t-vanilla-1-1']).build();
    const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
    expect(r.state.players[0].hand).toHaveLength(10); expect(r.events).toContainEqual({ e: 'burn', p: 0, cardId: 't-vanilla-3-3' });
  });
  it('fatigue deals 1, then 2, and can end the game', () => {
    let s = scenario(FIX_DB, { active: 1 }).hero(0, { hp: 2 }).deck(1, Array(5).fill('t-vanilla-1-1')).build();
    s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state; expect(s.players[0].hp).toBe(1);
    s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state;
    const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
    expect(r.state.winner).toBe(1); expect(r.events).toContainEqual({ e: 'fatigue', p: 0, n: 2 });
    expect(r.state.phase).toBe('over');
  });
  it('only the active player may end the turn', () => {
    const s = scenario(FIX_DB, { active: 0 }).build();
    expect(() => applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('clears tempAtk at turn end and resets attacksMade at turn start', () => {
    const s = scenario(FIX_DB, { active: 0 })
      .board(0, [{ cardId: 't-vanilla-1-1', tempAtk: 2, attacksMade: 1 }])
      .deck(0, ['t-vanilla-1-1']).deck(1, ['t-vanilla-1-1']).build();
    const mid = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state;
    expect(mid.players[0].board[0]?.tempAtk).toBe(0); expect(mid.players[0].board[0]?.attacksMade).toBe(1);
    const back = applyAction(mid, { t: 'endTurn', p: 1 }, FIX_DB).state;
    expect(back.players[0].board[0]?.attacksMade).toBe(0);
  });
  it('addToHand adds a new entity with the next id and emits gain', () => {
    const s = scenario(FIX_DB, { active: 0 }).hand(0, ['t-vanilla-1-1']).build();
    const before = s.nextId; const events: GameEvent[] = [];
    addToHand(s, 0, 't-vanilla-3-3', events);
    expect(s.players[0].hand).toHaveLength(2);
    expect(s.players[0].hand[1]).toEqual({ id: before, cardId: 't-vanilla-3-3' });
    expect(s.nextId).toBe(before + 1);
    expect(events).toEqual([{ e: 'gain', p: 0, card: before }]);
  });
  it('addToHand burns at a full hand without consuming an id', () => {
    const s = scenario(FIX_DB, { active: 0 }).hand(0, Array(10).fill('t-vanilla-1-1')).build();
    const before = s.nextId; const events: GameEvent[] = [];
    addToHand(s, 0, 't-vanilla-3-3', events);
    expect(s.players[0].hand).toHaveLength(10); expect(s.nextId).toBe(before);
    expect(events).toContainEqual({ e: 'burn', p: 0, cardId: 't-vanilla-3-3' });
    expect(events.some((e) => e.e === 'gain')).toBe(false);
  });
});
