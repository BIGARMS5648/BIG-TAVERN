import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/apply';
import { evalAmount } from '../src/targets';
import type { GameState } from '../src/types';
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
  it('validation order: cost is checked before the target; a missing target is its own reason', () => {
    const poor = scenario(FIX_DB).coins(0, 0, 0).hand(0, ['t-snipe']).build();
    expect(() => applyAction(poor, { t: 'play', p: 0, card: idOf(poor, 0, 'hand', 0), target: 99 }, FIX_DB)).toThrow(/not enough coins/);
    const rich = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-snipe']).build();
    expect(() => applyAction(rich, { t: 'play', p: 0, card: idOf(rich, 0, 'hand', 0) }, FIX_DB)).toThrow(/no valid target/);
    const withEnemy = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-snipe']).board(1, ['t-vanilla-1-1']).build();
    expect(() => applyAction(withEnemy, { t: 'play', p: 0, card: idOf(withEnemy, 0, 'hand', 0), target: 99 }, FIX_DB)).toThrow(/invalid target/);
  });
  const play = (s: GameState, card: string, target?: number, pos?: number) => {
    const id = s.players[0].hand.find((c) => c.cardId === card)!.id;
    return applyAction(s, { t: 'play', p: 0, card: id, target, pos }, FIX_DB);
  };
  it('untilTurnEnd buff sets tempAtk only and endTurn clears it', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-surge']).board(0, ['t-vanilla-1-1']).build();
    const r = play(s, 't-surge', idOf(s, 0, 'board', 0));
    expect(r.state.players[0].board[0]).toMatchObject({ atk: 1, hp: 1, maxHp: 1, tempAtk: 3 });
    const e = applyAction(r.state, { t: 'endTurn', p: 0 }, FIX_DB);
    expect(e.state.players[0].board[0]?.tempAtk).toBe(0);
  });
  it('summons land right of a minion source but at the right end for a spell', () => {
    const a = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-summoner']).board(0, ['t-vanilla-3-3', 't-vanilla-3-3']).build();
    const r = play(a, 't-summoner', undefined, 0);
    expect(r.state.players[0].board.map((m) => m.cardId)).toEqual(['t-summoner', 't-vanilla-1-1', 't-vanilla-1-1', 't-vanilla-3-3', 't-vanilla-3-3']);
    const b = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-spell-summon']).board(0, ['t-vanilla-3-3', 't-vanilla-3-3']).build();
    const r2 = play(b, 't-spell-summon');
    expect(r2.state.players[0].board.map((m) => m.cardId)).toEqual(['t-vanilla-3-3', 't-vanilla-3-3', 't-vanilla-1-1', 't-vanilla-1-1']);
  });
  it('a random target on an empty pool does nothing and does not advance the rng', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-rand']).build();
    const r = play(s, 't-rand');
    expect(r.state.rng).toBe(s.rng);
    expect(r.events.some((e) => e.e === 'damage')).toBe(false);
  });
  it('a random target still hits a stealthed enemy minion', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-rand']).board(1, ['t-sneak']).build();
    const r = play(s, 't-rand');
    expect(r.state.players[1].board).toHaveLength(0);
    expect(r.state.rng).not.toBe(s.rng);
  });
  it('armor absorbs hero damage before health', () => {
    const s = scenario(FIX_DB).hero(1, { armor: 1 }).coins(0, 5, 5).hand(0, ['t-bolt']).build();
    const r = play(s, 't-bolt', 2);
    expect(r.state.players[1]).toMatchObject({ armor: 0, hp: 29 });
  });
  it('freeze, destroy, grant and a capped minion heal', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-frost', 't-smite', 't-grant', 't-mend'])
      .board(0, [{ cardId: 't-vanilla-3-3', hp: 1 }]).board(1, ['t-vanilla-1-1']).build();
    const friend = idOf(s, 0, 'board', 0);
    const enemy = idOf(s, 1, 'board', 0);
    let r = play(s, 't-frost', enemy);
    expect(r.state.players[1].board[0]?.frozenOnTurn).toBe(s.turn);
    expect(r.events.some((e) => e.e === 'freeze')).toBe(true);
    r = play(r.state, 't-grant', friend);
    expect(r.state.players[0].board[0]?.keywords).toContain('guard');
    r = play(r.state, 't-mend', friend);
    expect(r.state.players[0].board[0]?.hp).toBe(3);
    expect(r.events.find((e) => e.e === 'heal')).toMatchObject({ n: 2 });
    r = play(r.state, 't-smite', enemy);
    expect(r.state.players[1].board).toHaveLength(0);
  });
  it('evalAmount handles every per variant with times and plus', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-1-1', 't-vanilla-1-1', { cardId: 't-vanilla-3-3', parts: ['a', 'b'] }]).board(1, ['t-vanilla-1-1']).build();
    const host = s.players[0].board[2]!.id;
    const ctx = { owner: 0 as const, source: null, host };
    expect(evalAmount(s, 4, ctx)).toBe(4);
    expect(evalAmount(s, { per: 'friendlyMinions' }, ctx)).toBe(3);
    expect(evalAmount(s, { per: 'friendlyMinions', times: 2, plus: 1 }, ctx)).toBe(7);
    expect(evalAmount(s, { per: 'enemyMinions', times: 3 }, ctx)).toBe(3);
    expect(evalAmount(s, { per: 'partsOnHost', times: 2, plus: 1 }, ctx)).toBe(5);
    expect(evalAmount(s, { per: 'partsOnHost' }, { owner: 0, source: null })).toBe(0);
  });
  it('a target that dies mid-ability is not hit by the next effect', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-double']).board(1, ['t-vanilla-1-1']).build();
    const r = play(s, 't-double', idOf(s, 1, 'board', 0));
    // the minion is at hp <= 0 after the first hit, so it is no longer a valid target for the second
    expect(r.events.filter((e) => e.e === 'damage')).toHaveLength(1);
  });
});
