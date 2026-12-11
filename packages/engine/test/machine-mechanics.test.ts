import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/apply';
import { scenario, idOf } from '../src/testing/scenario';
import type { ActionResult } from '../src/types';
import { FIX_DB } from './fixtures';

describe('machine mechanics', () => {
  it('parts add stats, need a machine host, cap at 3 and trigger complete', () => {
    let s = scenario(FIX_DB).coins(0, 9, 9).hand(0, ['t-gear', 't-gear', 't-gear', 't-gear']).board(0, ['t-frame', 't-vanilla-1-1']).board(1, ['t-vanilla-1-1']).build();
    const host = idOf(s, 0, 'board', 0);
    expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 1) }, FIX_DB)).toThrow(IllegalAction);
    let r!: ActionResult; for (let i = 0; i < 3; i++) { r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: host }, FIX_DB); s = r.state; }
    expect(s.players[0].board[0]).toMatchObject({ atk: 5, hp: 5, maxHp: 5, parts: ['t-gear', 't-gear', 't-gear'] });
    expect(r.events).toContainEqual({ e: 'complete', minion: host }); expect(s.players[1].board).toHaveLength(0); expect(s.players[1].hp).toBe(27);
    expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: host }, FIX_DB)).toThrow(IllegalAction);
  });
  it('wind-up sleeps, ticks on its owner\'s turns and wakes with its effect', () => {
    let s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-spring']).deck(0, Array(5).fill('t-vanilla-1-1')).deck(1, Array(5).fill('t-vanilla-1-1')).build();
    s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
    s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
    expect(s.players[0].board[0]!.windup).toBe(1);
    expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
    s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
    expect(r.state.players[0].board[0]!.windup).toBeNull(); expect(r.state.players[1].hp).toBe(28);
    expect(applyAction(r.state, { t: 'attack', p: 0, attacker: idOf(r.state, 0, 'board', 0), target: 2 }, FIX_DB).state.players[1].hp).toBe(24);
  });
  it('winding down to 0 wakes at once, but a minion played this turn still cannot attack', () => {
    let s = scenario(FIX_DB).coins(0, 9, 9).hand(0, ['t-spring', 't-key']).build();
    s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB);
    expect(r.state.players[0].board[0]!.windup).toBeNull(); expect(r.state.players[1].hp).toBe(28);
    expect(() => applyAction(r.state, { t: 'attack', p: 0, attacker: idOf(r.state, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('overheat rises on attacks and on other machines, then explodes and dies', () => {
    let s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-cog']).board(0, ['t-boiler']).board(1, ['t-vanilla-1-1']).build();
    s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
    expect(s.players[0].board[0]!.heat).toBe(1);
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(r.events.some(e => e.e === 'explode')).toBe(true);
    expect(r.state.players[0].board.map(m => m.cardId)).toEqual(['t-cog']); expect(r.state.players[1].board).toHaveLength(0);
    expect(r.state.players[1].hp).toBe(25);
  });
  it('an explosion that kills the enemy hero ends the game', () => {
    const s = scenario(FIX_DB).hero(1, { hp: 4 }).board(0, [{ cardId: 't-boiler', heat: 1 }]).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(r.events.some(e => e.e === 'explode')).toBe(true); expect(r.state.winner).toBe(0);
  });
});
