import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/apply';
import { idOf, scenario } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

describe('playing cards', () => {
  it('plays a minion: pays, places at the right end, cannot attack this turn', () => {
    const s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-vanilla-3-3']).board(0, ['t-vanilla-1-1']).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.players[0].coins).toBe(0);
    expect(r.state.players[0].board.map((m) => m.cardId)).toEqual(['t-vanilla-1-1', 't-vanilla-3-3']);
    expect(() => applyAction(r.state, { t: 'attack', p: 0, attacker: r.state.players[0].board[1]!.id, target: 2 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('rejects a card that costs more than the coins', () => {
    const s = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-vanilla-3-3']).build();
    expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction);
  });
  it('a targeted spell needs a valid target; stealthed enemies are not valid', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-snipe']).board(1, ['t-sneak']).build();
    const card = idOf(s, 0, 'hand', 0);
    expect(() => applyAction(s, { t: 'play', p: 0, card }, FIX_DB)).toThrow(IllegalAction);
    expect(() => applyAction(s, { t: 'play', p: 0, card, target: idOf(s, 1, 'board', 0) }, FIX_DB)).toThrow(IllegalAction);
  });
  it('summon into a full board fails without exceeding 7', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-summoner']).board(0, Array(6).fill('t-vanilla-1-1')).build();
    const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.players[0].board).toHaveLength(7);
    expect(r.events.filter((e) => e.e === 'summonFailed')).toHaveLength(2);
  });
  it('draw and add-to-hand burn past 10 cards', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-drawer', ...Array(8).fill('t-vanilla-1-1'), 't-gift']).deck(0, ['t-vanilla-3-3', 't-vanilla-3-3']).build();
    let r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
    expect(r.state.players[0].hand).toHaveLength(10);
    expect(r.events.filter((e) => e.e === 'burn')).toHaveLength(1);
    r = applyAction(r.state, { t: 'play', p: 0, card: r.state.players[0].hand.find((c) => c.cardId === 't-gift')!.id }, FIX_DB);
    expect(r.state.players[0].hand).toHaveLength(10);
    expect(r.events.filter((e) => e.e === 'burn')).toHaveLength(2);
  });
  it('the welcome drink adds a coin; the hero ability costs 2 and works once per turn', () => {
    let s = scenario(FIX_DB).coins(0, 4, 4).hand(0, ['tok-welcome']).build();
    s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
    expect(s.players[0].coins).toBe(5);
    s = applyAction(s, { t: 'heroAbility', p: 0 }, FIX_DB).state;
    expect(s.players[0].coins).toBe(3);
    expect(s.players[0].armor).toBe(2);
    expect(() => applyAction(s, { t: 'heroAbility', p: 0 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('a bolt hits a chosen hero or minion; dead minions are removed', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-bolt', 't-bolt']).board(1, ['t-vanilla-1-1']).build();
    let r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
    expect(r.state.players[1].board).toHaveLength(0);
    r = applyAction(r.state, { t: 'play', p: 0, card: idOf(r.state, 0, 'hand', 0), target: 2 }, FIX_DB);
    expect(r.state.players[1].hp).toBe(28);
  });
  it('heal is capped at 30; the buffer buffs a friendly minion and is optional with no target', () => {
    let s = scenario(FIX_DB).hero(0, { hp: 29 }).coins(0, 5, 5).hand(0, ['t-healer', 't-buffer']).build();
    s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
    expect(s.players[0].hp).toBe(30);
    const empty = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-buffer']).build();
    const alone = applyAction(empty, { t: 'play', p: 0, card: idOf(empty, 0, 'hand', 0) }, FIX_DB).state;
    expect(alone.players[0].board).toHaveLength(1);
    expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction); // healer is a valid target, so one is required
    const buffed = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-buffer']).board(0, ['t-vanilla-1-1']).build();
    const r = applyAction(buffed, { t: 'play', p: 0, card: idOf(buffed, 0, 'hand', 0), target: idOf(buffed, 0, 'board', 0) }, FIX_DB);
    expect(r.state.players[0].board[0]).toMatchObject({ atk: 3, hp: 3, maxHp: 3 });
  });
  it('an illegal play leaves no partial state', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-bolt']).build();
    expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: 99 }, FIX_DB)).toThrow(IllegalAction);
    expect(s.players[0].coins).toBe(5);
  });
});
