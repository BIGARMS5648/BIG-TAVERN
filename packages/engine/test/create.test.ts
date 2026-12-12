import { describe, expect, it } from 'vitest';
import { applyAction, createGame, IllegalAction, makeDb, HIDDEN_CARD, HIDDEN_TRAP } from '../src/index';
import { scenario, idOf } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

const DECK = Array(30).fill('t-vanilla-1-1');
const cfg = { seed: 1, decks: [DECK, DECK] as [string[], string[]], heroes: ['t-hero', 't-hero'] as [string, string] };

describe('createGame and mulligan', () => {
  it('deals 3 to the first player and 4 to the second', () => {
    const s = createGame(cfg, FIX_DB);
    expect(s.phase).toBe('mulligan'); expect(s.players[0].hand).toHaveLength(3); expect(s.players[1].hand).toHaveLength(4);
    expect(s.players[0].deck).toHaveLength(27); expect(s.players[0].hp).toBe(30);
  });
  it('starts turn 1 for the first player after both mulligans, second gets the welcome drink', () => {
    let s = createGame(cfg, FIX_DB);
    s = applyAction(s, { t: 'mulligan', p: 1, replace: [] }, FIX_DB).state;
    expect(s.phase).toBe('mulligan');
    const r = applyAction(s, { t: 'mulligan', p: 0, replace: [] }, FIX_DB); s = r.state;
    expect(s.phase).toBe('main'); expect(s.turn).toBe(1); expect(s.active).toBe(0);
    expect(s.players[0].hand).toHaveLength(4); expect(s.players[0].coins).toBe(1); expect(s.players[0].maxCoins).toBe(1);
    expect(s.players[1].hand.map(c => c.cardId)).toContain('tok-welcome'); expect(s.players[1].hand).toHaveLength(5);
    expect(r.events).toContainEqual({ e: 'turnStart', p: 0, turn: 1 });
  });
  it('mulligan replaces exactly the chosen cards, deterministically', () => {
    const mixed = [...Array(15).fill('t-vanilla-1-1'), ...Array(15).fill('t-vanilla-3-3')];
    const c2 = { ...cfg, decks: [mixed, mixed] as [string[], string[]] };
    const a = createGame(c2, FIX_DB); const ids = a.players[0].hand.slice(0, 2).map(c => c.id);
    const ra = applyAction(a, { t: 'mulligan', p: 0, replace: ids }, FIX_DB).state;
    const rb = applyAction(createGame(c2, FIX_DB), { t: 'mulligan', p: 0, replace: ids }, FIX_DB).state;
    expect(ra).toEqual(rb); expect(ra.players[0].hand).toHaveLength(3); expect(ra.players[0].deck).toHaveLength(27);
    expect(ra.players[0].hand.map(c => c.id)).not.toContain(ids[0]);
    expect(ra.players[0].hand.map(c => c.id)).not.toContain(ids[1]);
  });
  it('rejects a second mulligan, a mulligan of cards not in hand, and actions after the game is over', () => {
    const s = createGame(cfg, FIX_DB);
    expect(() => applyAction(s, { t: 'mulligan', p: 0, replace: [9999] }, FIX_DB)).toThrow(IllegalAction);
    const once = applyAction(s, { t: 'mulligan', p: 0, replace: [] }, FIX_DB).state;
    expect(() => applyAction(once, { t: 'mulligan', p: 0, replace: [] }, FIX_DB)).toThrow(IllegalAction);
    const over = applyAction(once, { t: 'concede', p: 0 }, FIX_DB);
    expect(over.state.winner).toBe(1); expect(over.events).toContainEqual({ e: 'gameOver', winner: 1 });
    expect(() => applyAction(over.state, { t: 'concede', p: 1 }, FIX_DB)).toThrow(IllegalAction);
  });
  it('does not mutate its input', () => {
    const s = createGame(cfg, FIX_DB); const copy = structuredClone(s);
    applyAction(s, { t: 'mulligan', p: 0, replace: [] }, FIX_DB); expect(s).toEqual(copy);
  });
});

describe('makeDb', () => {
  it('contains the hidden cards, throws on duplicates and unknown lookups', () => {
    expect(FIX_DB.card(HIDDEN_CARD).cost).toBe(0);
    expect(FIX_DB.card(HIDDEN_TRAP).type).toBe('trap');
    expect(() => FIX_DB.card('nope')).toThrow();
    expect(() => FIX_DB.hero('nope')).toThrow();
    const c = FIX_DB.card('t-vanilla-1-1');
    expect(() => makeDb([c, c], FIX_DB.heroes())).toThrow();
    expect(() => makeDb([], [...FIX_DB.heroes(), ...FIX_DB.heroes()])).toThrow();
  });
  it('createGame throws when the db lacks the welcome drink', () => {
    const bare = makeDb([FIX_DB.card('t-vanilla-1-1')], FIX_DB.heroes());
    expect(() => createGame(cfg, bare)).toThrow();
  });
});

describe('scenario builder', () => {
  it('builds a main-phase state with the defaults', () => {
    const s = scenario(FIX_DB)
      .hand(0, ['t-vanilla-1-1']).board(0, ['t-vanilla-3-3', { cardId: 't-vanilla-1-1', hp: 5 }])
      .coins(0, 3, 4).hero(1, { hp: 10, armor: 2 }).deck(1, ['t-vanilla-1-1']).traps(1, [HIDDEN_TRAP]).build();
    expect(s.phase).toBe('main'); expect(s.turn).toBe(5); expect(s.first).toBe(0); expect(s.active).toBe(0);
    expect(s.players[0].hp).toBe(30); expect(s.players[0].heroId).toBe('t-hero');
    expect(s.players[0].coins).toBe(3); expect(s.players[0].maxCoins).toBe(4);
    expect(s.players[1].hp).toBe(10); expect(s.players[1].armor).toBe(2);
    const m = s.players[0].board[0]!;
    expect(m).toMatchObject({ atk: 3, hp: 3, owner: 0, playedOnTurn: 4, windup: null, heat: null });
    expect(s.players[0].board[1]).toMatchObject({ hp: 5, maxHp: 5 });
    expect(new Set([idOf(s, 0, 'hand', 0), idOf(s, 0, 'board', 0), idOf(s, 0, 'board', 1), idOf(s, 1, 'deck', 0), idOf(s, 1, 'traps', 0)]).size).toBe(5);
    expect(() => idOf(s, 0, 'hand', 3)).toThrow();
  });
});
