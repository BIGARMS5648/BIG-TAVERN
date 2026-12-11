import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/apply';
import { scenario, idOf } from '../src/testing/scenario';
import type { GameEvent } from '../src/types';
import { springTraps } from '../src/traps';
import { FIX_DB } from './fixtures';

describe('traps', () => {
  it('a trap that destroys the attacker stops the attack: no damage, attack used', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3', 't-vanilla-3-3']).traps(1, ['t-pit']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(r.state.players[1].hp).toBe(30); expect(r.state.players[0].board).toHaveLength(1);
    expect(r.state.players[1].traps).toHaveLength(0); expect(r.events.some(e => e.e === 'trapSprung')).toBe(true);
  });
  it('traps never spring on their owner\'s turn and the zone holds 3', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-pit', 't-ward', 't-grave', 't-ambush']).board(0, ['t-vanilla-3-3']).traps(0, []).build();
    let t = s; for (let i = 0; i < 3; i++) t = applyAction(t, { t: 'play', p: 0, card: idOf(t, 0, 'hand', 0) }, FIX_DB).state;
    expect(t.players[0].traps).toHaveLength(3);
    expect(() => applyAction(t, { t: 'play', p: 0, card: idOf(t, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction);
    const r = applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(r.state.players[0].traps).toHaveLength(3);
  });
  it('play, spell and death traps each spring on their own event', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-vanilla-1-1', 't-bolt']).board(1, ['t-vanilla-1-1']).traps(1, ['t-ambush', 't-ward', 't-grave']).build();
    let r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.players[0].board).toHaveLength(0);
    r = applyAction(r.state, { t: 'play', p: 0, card: idOf(r.state, 0, 'hand', 0), target: idOf(r.state, 1, 'board', 0) }, FIX_DB);
    expect(r.state.players[1].armor).toBe(3); expect(r.state.players[1].board.map(m => m.cardId)).toEqual(['t-vanilla-3-3']);
    const sprung = r.events.filter(e => e.e === 'trapSprung').map(e => (e as { cardId: string }).cardId);
    expect(sprung).toEqual(['t-grave', 't-ward']);                // the death resolves before the spell trap checks
  });
  it('two traps for the same event spring in the order they were set', () => {
    const s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-vanilla-3-3']).traps(1, ['t-ward', 't-ambush', 't-ambush']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.events.filter(e => e.e === 'trapSprung').map(e => (e as { trap: number }).trap)).toEqual([idOf(s, 1, 'traps', 1), idOf(s, 1, 'traps', 2)]);
    expect(r.state.players[0].board).toHaveLength(0); expect(r.state.players[1].traps.map(t => t.cardId)).toEqual(['t-ward']);
  });
  it('once the trigger source is gone, later traps for that event stay set', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-vanilla-1-1']).traps(1, ['t-ambush', 't-ambush']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.events.filter(e => e.e === 'trapSprung')).toHaveLength(1); expect(r.state.players[1].traps).toHaveLength(1);
  });

  const sprungIds = (events: { e: string }[]): string[] => events.filter(e => e.e === 'trapSprung').map(e => (e as unknown as { cardId: string }).cardId);

  it('cancelAttack: the attacker survives, no damage, the attack is used', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).traps(1, ['t-halt']).build();
    const a = idOf(s, 0, 'board', 0);
    const r = applyAction(s, { t: 'attack', p: 0, attacker: a, target: 2 }, FIX_DB);
    expect(r.state.players[1].hp).toBe(30); expect(r.state.players[1].traps).toHaveLength(0);
    expect(r.state.players[0].board[0]!.attacksMade).toBe(1);
    expect(() => applyAction(r.state, { t: 'attack', p: 0, attacker: a, target: 2 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('a hero attack springs enemyAttacksHero and enemyAttacks traps in set order', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).traps(1, ['t-hero-pit', 't-halt']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(sprungIds(r.events)).toEqual(['t-hero-pit', 't-halt']); expect(r.state.players[1].armor).toBe(1);
  });
  it('a minion attack leaves an enemyAttacksHero trap set', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-vanilla-1-1']).traps(1, ['t-hero-pit']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
    expect(sprungIds(r.events)).toEqual([]); expect(r.state.players[1].traps).toHaveLength(1);
  });
  it('friendlyMinionDies springs once per trap per death of the non-active player\'s minion', () => {
    const one = scenario(FIX_DB).hand(0, ['t-sweep']).board(1, ['t-vanilla-1-1', 't-vanilla-1-1']).traps(1, ['t-grave']).build();
    let r = applyAction(one, { t: 'play', p: 0, card: idOf(one, 0, 'hand', 0) }, FIX_DB);
    expect(sprungIds(r.events)).toEqual(['t-grave']); expect(r.state.players[1].board.map(m => m.cardId)).toEqual(['t-vanilla-3-3']);
    const two = scenario(FIX_DB).hand(0, ['t-sweep']).board(1, ['t-vanilla-1-1', 't-vanilla-1-1']).traps(1, ['t-grave', 't-grave']).build();
    r = applyAction(two, { t: 'play', p: 0, card: idOf(two, 0, 'hand', 0) }, FIX_DB);
    expect(sprungIds(r.events)).toEqual(['t-grave', 't-grave']); expect(r.state.players[1].board).toHaveLength(2);
  });
  it('friendlyMinionDies does not spring for the active player\'s own deaths', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(0, ['t-vanilla-1-1']).traps(0, ['t-grave']).traps(1, ['t-grave']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB);
    expect(r.state.players[0].board).toHaveLength(0); expect(sprungIds(r.events)).toEqual([]);
    expect(r.state.players[0].traps).toHaveLength(1); expect(r.state.players[1].traps).toHaveLength(1);
  });
  it('no trap springs once the game is over', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).traps(1, ['t-burn', 't-halt']).build();
    const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
    expect(r.state.phase).toBe('over'); expect(sprungIds(r.events)).toEqual(['t-burn']); expect(r.state.players[1].traps).toHaveLength(1);
    const o = scenario(FIX_DB).traps(1, ['t-halt']).build(); o.phase = 'over';
    const events: GameEvent[] = [];
    springTraps(o, 1, 'enemyAttacks', { owner: 1, source: null }, events, FIX_DB);
    expect(events).toEqual([]); expect(o.players[1].traps).toHaveLength(1);
  });
  it('trap casts count toward the loop guard: after it trips a sprung trap does nothing', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(1, ['t-echo']).traps(1, ['t-ward']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
    expect(r.events.filter(e => e.e === 'loopGuard')).toHaveLength(1);
    expect(sprungIds(r.events)).toEqual(['t-ward']); expect(r.state.players[1].armor).toBe(0);
  });
});
