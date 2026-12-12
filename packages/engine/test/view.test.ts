import { describe, expect, it } from 'vitest';
import { createGame } from '../src/create';
import { applyAction } from '../src/apply';
import { HIDDEN_CARD, HIDDEN_TRAP } from '../src/db';
import { stateHash } from '../src/hash';
import { viewFor } from '../src/view';
import { scenario } from '../src/testing/scenario';
import { FIX_DB } from './fixtures';

describe('viewFor', () => {
  it('a view hides the opponent hand, traps, both deck orders and the rng', () => {
    const s = scenario(FIX_DB).hand(1, ['t-bolt']).traps(1, ['t-pit']).deck(0, ['t-vanilla-3-3']).deck(1, ['t-viper']).build();
    const v = viewFor(s, 0); const text = JSON.stringify(v);
    expect(v.rng).toBe(0); expect(text).not.toContain('t-bolt'); expect(text).not.toContain('t-pit');
    expect(text).not.toContain('t-viper'); expect(text).not.toContain('t-vanilla-3-3');
    expect(v.players[1].hand).toHaveLength(1); expect(v.players[1].traps).toHaveLength(1);
  });
  it('keeps the viewer, the own hand, own traps and public zones', () => {
    const s = scenario(FIX_DB).hand(0, ['t-bolt']).traps(0, ['t-pit']).board(1, ['t-guard']).build();
    const v = viewFor(s, 0);
    expect(v.viewer).toBe(0);
    expect(v.players[0].hand[0]!.cardId).toBe('t-bolt');
    expect(v.players[0].traps[0]!.cardId).toBe('t-pit');
    expect(v.players[1].board[0]!.cardId).toBe('t-guard');
    const o = viewFor(s, 1);
    expect(o.players[0].hand[0]!.cardId).toBe(HIDDEN_CARD);
    expect(o.players[0].traps[0]!.cardId).toBe(HIDDEN_TRAP);
  });
  it('does not mutate the source state', () => {
    const s = scenario(FIX_DB).hand(1, ['t-bolt']).deck(0, ['t-viper']).build();
    const before = stateHash(s);
    viewFor(s, 0);
    expect(stateHash(s)).toBe(before);
  });
  it('lists decks sorted by entity id so the shuffle order does not leak', () => {
    const deck = Array.from({ length: 30 }, (_, i) => (i % 2 ? 't-vanilla-1-1' : 't-viper'));
    let s = createGame({ seed: 5, decks: [deck, deck], heroes: ['t-hero', 't-hero'] }, FIX_DB);
    s = applyAction(s, { t: 'mulligan', p: 0, replace: s.players[0].hand.slice(0, 2).map((c) => c.id) }, FIX_DB).state;
    const ids = (d: { id: number }[]) => d.map((c) => c.id);
    const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
    expect(ids(s.players[0].deck)).not.toEqual(sorted(ids(s.players[0].deck)));
    const v = viewFor(s, 0);
    for (const p of [0, 1] as const) {
      expect(ids(v.players[p].deck)).toEqual(sorted(ids(s.players[p].deck)));
      expect(v.players[p].deck.every((c) => c.cardId === HIDDEN_CARD)).toBe(true);
    }
  });
});

describe('stateHash', () => {
  it('is identical for states equal up to key order and differs after any action', () => {
    const s = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-vanilla-1-1']).build();
    const reordered = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(s).reverse()))) as typeof s;
    reordered.players[0] = Object.fromEntries(Object.entries(reordered.players[0]).reverse()) as typeof s.players[0];
    expect(stateHash(reordered)).toBe(stateHash(s));
    for (const a of [{ t: 'borrow', p: 0 }, { t: 'endTurn', p: 0 }] as const) {
      expect(stateHash(applyAction(s, a, FIX_DB).state)).not.toBe(stateHash(s));
    }
  });
});
