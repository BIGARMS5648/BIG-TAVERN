import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/apply';
import { scenario, idOf } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

describe('triggers', () => {
  it('death summons appear where the minion died', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(1, ['t-vanilla-1-1', 't-death-summon', 't-vanilla-3-3']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 1, 'board', 1) }, FIX_DB);
    expect(r.state.players[1].board.map(m => m.cardId)).toEqual(['t-vanilla-1-1', 't-vanilla-1-1', 't-vanilla-3-3']);
  });
  it('turn-start triggers fire for the owner only', () => {
    const s = scenario(FIX_DB, { active: 1 }).board(0, ['t-ticker']).deck(0, ['t-vanilla-1-1']).build();
    const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
    expect(r.state.players[1].hp).toBe(29);
  });
  it('an endless death loop stops with loopGuard and the game goes on', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(1, ['t-echo']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
    expect(r.events.filter(e => e.e === 'loopGuard')).toHaveLength(1); expect(r.state.phase).toBe('main');
  });
  it('turn-end triggers fire for the owner only', () => {
    const s = scenario(FIX_DB).board(0, ['t-tock']).board(1, ['t-tock']).deck(1, ['t-vanilla-1-1']).build();
    const r = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB);
    expect(r.state.players[1].hp).toBe(29); expect(r.state.players[0].hp).toBe(30);
  });
  it('a lethal turn-end trigger ends the game: no flip, no draw', () => {
    const s = scenario(FIX_DB).hero(1, { hp: 1 }).board(0, ['t-tock']).deck(1, ['t-vanilla-1-1']).build();
    const r = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB);
    expect(r.state.phase).toBe('over'); expect(r.state.winner).toBe(0);
    expect(r.state.active).toBe(0); expect(r.state.turn).toBe(s.turn);
    expect(r.state.players[1].deck).toHaveLength(1); expect(r.state.players[1].hand).toHaveLength(0);
    expect(r.events.some(e => e.e === 'turnStart')).toBe(false);
  });
});
