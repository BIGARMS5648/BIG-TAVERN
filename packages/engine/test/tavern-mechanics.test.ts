import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/apply';
import { scenario, idOf } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

describe('tavern mechanics', () => {
  it('toast needs three friendly minions counting itself', () => {
    const two = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-toaster']).board(0, ['t-vanilla-1-1']).build();
    expect(applyAction(two, { t: 'play', p: 0, card: idOf(two, 0, 'hand', 0) }, FIX_DB).state.players[0].board[0]!.atk).toBe(1);
    const three = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-toaster']).board(0, ['t-vanilla-1-1', 't-vanilla-1-1']).build();
    const r = applyAction(three, { t: 'play', p: 0, card: idOf(three, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.players[0].board.map(m => m.atk)).toEqual([2, 2, 2]);
  });
  it('toast does not count a dead minion', () => {
    const s = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-toaster']).board(0, ['t-vanilla-1-1', 't-vanilla-1-1']).build();
    s.players[0].board[1]!.hp = 0;
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.players[0].board.map(m => m.atk)).toEqual([1, 2]); // dead one swept, no buff
  });
  it('tribeCount still works', () => {
    const one = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-tribe-gate']).board(0, ['t-vanilla-1-1']).build();
    expect(applyAction(one, { t: 'play', p: 0, card: idOf(one, 0, 'hand', 0) }, FIX_DB).state.players[0].armor).toBe(0);
    const two = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-tribe-gate']).board(0, ['t-chain']).build();
    expect(applyAction(two, { t: 'play', p: 0, card: idOf(two, 0, 'hand', 0) }, FIX_DB).state.players[0].armor).toBe(3);
  });
  it('tip coins can go past 10', () => {
    const s = scenario(FIX_DB).coins(0, 10, 10).hand(0, ['t-tipper']).build();
    expect(applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state.players[0].coins).toBe(12);
  });
  it('tipsy bonuses apply only while damaged', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(0, ['t-brawler']).board(1, ['t-vanilla-3-3']).build();
    const hit = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB).state;
    const r = applyAction(hit, { t: 'attack', p: 0, attacker: idOf(hit, 0, 'board', 0), target: idOf(hit, 1, 'board', 0) }, FIX_DB);
    expect(r.state.players[1].board).toHaveLength(0);
    const healthy = scenario(FIX_DB, { active: 1 }).board(0, ['t-brawler', 't-vanilla-1-1']).board(1, ['t-vanilla-3-3']).build();
    expect(applyAction(healthy, { t: 'attack', p: 1, attacker: idOf(healthy, 1, 'board', 0), target: idOf(healthy, 0, 'board', 1) }, FIX_DB).state.players[0].board).toHaveLength(1);
  });
  it('a damaged brawler forces the enemy to attack it (guard via hasKeyword)', () => {
    const s = scenario(FIX_DB, { active: 1 }).board(0, ['t-brawler', 't-vanilla-1-1']).board(1, ['t-vanilla-3-3']).build();
    s.players[0].board[0]!.hp = 3;
    expect(() => applyAction(s, { t: 'attack', p: 1, attacker: idOf(s, 1, 'board', 0), target: idOf(s, 0, 'board', 1) }, FIX_DB)).toThrow();
    const ok = applyAction(s, { t: 'attack', p: 1, attacker: idOf(s, 1, 'board', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB);
    expect(ok.state.players[0].board).toHaveLength(1); // the 3-hp brawler died to the 3-atk attacker
  });
  it('a brawler healed to full loses the bonus and is not stored in keywords', () => {
    const s = scenario(FIX_DB, { active: 1 }).board(0, ['t-brawler', 't-vanilla-1-1']).board(1, ['t-vanilla-3-3']).build();
    s.players[0].board[0]!.hp = 3;
    expect(s.players[0].board[0]!.keywords).toEqual([]);
    s.players[0].board[0]!.hp = 4;
    expect(applyAction(s, { t: 'attack', p: 1, attacker: idOf(s, 1, 'board', 0), target: idOf(s, 0, 'board', 1) }, FIX_DB).state.players[0].board).toHaveLength(1);
  });
});
