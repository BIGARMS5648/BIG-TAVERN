import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/apply';
import { scenario, idOf } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

describe('combat', () => {
  it('trades damage and records the dead in the graveyard', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-guard']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
    expect(r.state.players[1].board).toHaveLength(0); expect(r.state.players[0].board[0]!.hp).toBe(1);
    expect(r.state.players[1].graveyard).toEqual(['t-guard']);
  });
  it('guard must be attacked first; a stealthed guard does not count and cannot be attacked', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-guard', 't-vanilla-1-1']).build();
    expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
    const t = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, [{ cardId: 't-guard', keywords: ['guard', 'stealth'] }]).build();
    expect(() => applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: idOf(t, 1, 'board', 0) }, FIX_DB)).toThrow(IllegalAction);
    expect(applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: 2 }, FIX_DB).state.players[1].hp).toBe(27);
  });
  it('shield absorbs one hit, poison kills, poison into shield only pops it', () => {
    const s = scenario(FIX_DB).board(0, ['t-viper', 't-viper']).board(1, ['t-shield']).build();
    let r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
    expect(r.state.players[1].board[0]!.keywords).not.toContain('shield'); expect(r.state.players[1].board[0]!.hp).toBe(2);
    expect(r.state.players[0].board).toHaveLength(1);              // the first viper died to the 1 damage back
    r = applyAction(r.state, { t: 'attack', p: 0, attacker: idOf(r.state, 0, 'board', 0), target: idOf(r.state, 1, 'board', 0) }, FIX_DB);
    expect(r.state.players[1].board).toHaveLength(0);
  });
  it('lifesteal heals up to 30; armor absorbs hero damage first', () => {
    const s = scenario(FIX_DB).hero(0, { hp: 29 }).hero(1, { armor: 1 }).board(0, ['t-leech']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(r.state.players[0].hp).toBe(30); expect(r.state.players[1].armor).toBe(0); expect(r.state.players[1].hp).toBe(29);
  });
  it('charge attacks on the turn played; a minion attacks only once', () => {
    let s = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-rusher']).build();
    s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
    s = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB).state;
    expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('a minion frozen on the enemy turn misses its next turn and thaws after it', () => {
    let s = scenario(FIX_DB, { active: 1 }).coins(1, 1, 1).hand(1, ['t-frost']).board(0, ['t-vanilla-3-3']).deck(0, Array(5).fill('t-vanilla-1-1')).deck(1, Array(5).fill('t-vanilla-1-1')).build();
    s = applyAction(s, { t: 'play', p: 1, card: idOf(s, 1, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB).state;
    s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
    expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
    s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
    expect(applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB).state.players[1].hp).toBe(27);
  });
  it('both heroes at 0 in one action is a draw and ends the game', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-nova', 't-vanilla-1-1']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.winner).toBe('draw'); expect(r.state.phase).toBe('over');
    expect(r.events.filter(e => e.e === 'gameOver')).toHaveLength(1);
    expect(() => applyAction(r.state, { t: 'play', p: 0, card: idOf(r.state, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction);
  });
  it('death summons appear at the dead minion\'s former index', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-vanilla-3-3', 't-popper', 't-guard']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: idOf(s, 1, 'board', 2) }, FIX_DB);
    expect(r.state.players[1].board.map((m) => m.cardId)).toEqual(['t-vanilla-3-3', 't-popper']);
    const t = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-vanilla-3-3', 't-popper']).build();
    const popper = idOf(t, 1, 'board', 1);
    const u = applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: popper }, FIX_DB);
    expect(u.state.players[1].board.map((m) => m.cardId)).toEqual(['t-vanilla-3-3', 't-vanilla-1-1', 't-vanilla-1-1']);
  });
  it('draw 2 on an empty deck at 1 hp ends the game after one fatigue', () => {
    const s = scenario(FIX_DB).hero(0, { hp: 1 }).coins(0, 1, 1).hand(0, ['t-drawer']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.events.filter((e) => e.e === 'fatigue')).toHaveLength(1);
    expect(r.events.filter((e) => e.e === 'gameOver')).toHaveLength(1);
    expect(r.state.phase).toBe('over'); expect(r.state.winner).toBe(1);
  });
  it('lethal damage ends the ability: a later heal never happens', () => {
    const s = scenario(FIX_DB).coins(0, 0, 0).hand(0, ['t-suicide']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.phase).toBe('over'); expect(r.state.winner).toBe(1);
    expect(r.state.players[0].hp).toBeLessThanOrEqual(0);
    expect(r.events.some((e) => e.e === 'heal')).toBe(false);
  });
  it('minions dying in the same action as a hero are recorded, but their death abilities do not fire', () => {
    const s = scenario(FIX_DB).coins(0, 0, 0).hand(0, ['t-purge']).board(1, ['t-popper']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.phase).toBe('over'); expect(r.state.winner).toBe(0);
    expect(r.state.players[1].board).toHaveLength(0);
    expect(r.state.players[1].graveyard).toEqual(['t-popper']);
    expect(r.events.filter((e) => e.e === 'death')).toHaveLength(1);
    expect(r.events.some((e) => e.e === 'summon')).toBe(false);
    expect(r.events.filter((e) => e.e === 'gameOver')).toHaveLength(1);
  });
});
