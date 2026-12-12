import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '../src/apply';
import { legalActions } from '../src/legal';
import { scenario, idOf } from '../src/testing/scenario';
import { createGame } from '../src/create';
import type { Action, GameState } from '../src/types';
import { FIX_DB } from './fixtures';

const attacks = (acts: Action[]) => acts.filter((a) => a.t === 'attack') as Extract<Action, { t: 'attack' }>[];
const plays = (acts: Action[]) => acts.filter((a) => a.t === 'play') as Extract<Action, { t: 'play' }>[];

describe('legalActions', () => {
  it('every listed action applies, and attacks off the list are refused', () => {
    const s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-bolt', 't-vanilla-3-3', 't-vanilla-3-3']).board(0, ['t-vanilla-1-1']).board(1, ['t-guard', 't-vanilla-1-1']).build();
    const acts = legalActions(s, FIX_DB);
    for (const a of acts) expect(() => applyAction(s, a, FIX_DB)).not.toThrow();
    expect(acts.filter(a => a.t === 'attack').map(a => (a as { target: number }).target)).toEqual([idOf(s, 1, 'board', 0)]);
    expect(acts.some(a => a.t === 'borrow')).toBe(true); expect(acts.some(a => a.t === 'concede')).toBe(false);
    const attacker = idOf(s, 0, 'board', 0);
    for (const target of [idOf(s, 1, 'board', 1), 2]) {
      expect(acts.some((a) => a.t === 'attack' && a.target === target)).toBe(false);
      expect(() => applyAction(s, { t: 'attack', p: 0, attacker, target }, FIX_DB)).toThrow(IllegalAction);
    }
  });
  it('mulligan phase lists one empty mulligan per pending player; over lists nothing', () => {
    const g = createGame({ seed: 3, decks: [Array(30).fill('t-vanilla-1-1'), Array(30).fill('t-vanilla-1-1')], heroes: ['t-hero', 't-hero'] }, FIX_DB);
    expect(legalActions(g, FIX_DB)).toEqual([{ t: 'mulligan', p: 0, replace: [] }, { t: 'mulligan', p: 1, replace: [] }]);
    const one = applyAction(g, { t: 'mulligan', p: 1, replace: [] }, FIX_DB).state;
    expect(legalActions(one, FIX_DB)).toEqual([{ t: 'mulligan', p: 0, replace: [] }]);
    const over = applyAction(scenario(FIX_DB).build(), { t: 'concede', p: 0 }, FIX_DB).state;
    expect(legalActions(over, FIX_DB)).toEqual([]);
  });
  it('lists endTurn and no minion position', () => {
    const s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-vanilla-1-1']).build();
    const acts = legalActions(s, FIX_DB);
    expect(acts).toContainEqual({ t: 'endTurn', p: 0 });
    expect(plays(acts)).toEqual([{ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }]);
    expect('pos' in plays(acts)[0]!).toBe(false);
  });
  it('frozen, winding-up and already-attacked minions have no attacks; a just-played one needs charge', () => {
    const s = scenario(FIX_DB, { turn: 5 })
      .board(0, [{ cardId: 't-vanilla-3-3', frozenOnTurn: 4 }, { cardId: 't-spring' }, { cardId: 't-vanilla-1-1', attacksMade: 1 },
        { cardId: 't-vanilla-1-1', playedOnTurn: 5 }, { cardId: 't-rusher', playedOnTurn: 5 }]).build();
    expect(attacks(legalActions(s, FIX_DB)).map((a) => a.attacker)).toEqual([idOf(s, 0, 'board', 4)]);
  });
  it('attack targets: the hero and every non-stealthed enemy minion without guard', () => {
    const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-vanilla-1-1', { cardId: 't-sneak', keywords: ['stealth'] }]).build();
    expect(attacks(legalActions(s, FIX_DB)).map((a) => a.target)).toEqual([2, idOf(s, 1, 'board', 0)]);
  });
  it('a part needs a machine host; a trap needs a free trap slot', () => {
    const a = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-gear']).board(0, ['t-vanilla-1-1']).build();
    expect(plays(legalActions(a, FIX_DB))).toEqual([]);
    const b = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-gear']).board(0, ['t-cog']).build();
    expect(plays(legalActions(b, FIX_DB))).toEqual([{ t: 'play', p: 0, card: idOf(b, 0, 'hand', 0), target: idOf(b, 0, 'board', 0) }]);
    const c = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-pit']).traps(0, ['t-pit', 't-pit', 't-pit']).build();
    expect(plays(legalActions(c, FIX_DB))).toEqual([]);
    const d = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-pit']).traps(0, ['t-pit']).build();
    expect(plays(legalActions(d, FIX_DB))).toHaveLength(1);
  });
  it('unaffordable cards, full boards and target-less required spells are not listed', () => {
    const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-vanilla-3-3', 't-snipe']).board(0, Array(7).fill('t-vanilla-1-1')).build();
    expect(plays(legalActions(s, FIX_DB))).toEqual([]);
    const t = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-snipe']).build();
    expect(plays(legalActions(t, FIX_DB))).toEqual([]);
  });
  it('an optional target is listed once per valid choice', () => {
    const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-buffer']).board(0, ['t-vanilla-1-1', 't-vanilla-3-3']).build();
    expect(plays(legalActions(s, FIX_DB)).map((a) => a.target)).toEqual([idOf(s, 0, 'board', 0), idOf(s, 0, 'board', 1)]);
  });
  it('borrow is gone after borrowing this turn; the hero ability needs coins and one use per turn', () => {
    const s = scenario(FIX_DB).coins(0, 2, 2).build();
    expect(legalActions(s, FIX_DB)).toContainEqual({ t: 'heroAbility', p: 0 });
    const r = applyAction(s, { t: 'borrow', p: 0 }, FIX_DB).state;
    expect(legalActions(r, FIX_DB).some((a) => a.t === 'borrow')).toBe(false);
    const used = applyAction(r, { t: 'heroAbility', p: 0 }, FIX_DB).state;
    expect(legalActions(used, FIX_DB).some((a) => a.t === 'heroAbility')).toBe(false);
    expect(legalActions(scenario(FIX_DB).coins(0, 1, 1).build(), FIX_DB).some((a) => a.t === 'heroAbility')).toBe(false);
  });
  it('lists actions only for the active player', () => {
    const s: GameState = scenario(FIX_DB, { active: 1 }).coins(1, 1, 1).build();
    expect(legalActions(s, FIX_DB).every((a) => a.p === 1)).toBe(true);
  });
  it('a used or unaffordable hero ability is neither listed nor accepted', () => {
    const poor = scenario(FIX_DB).coins(0, 1, 1).build();
    expect(legalActions(poor, FIX_DB).some((a) => a.t === 'heroAbility')).toBe(false);
    expect(() => applyAction(poor, { t: 'heroAbility', p: 0 }, FIX_DB)).toThrow(/not enough coins/);
    const rich = scenario(FIX_DB).coins(0, 5, 5).build();
    const used = applyAction(rich, { t: 'heroAbility', p: 0 }, FIX_DB).state;
    expect(legalActions(used, FIX_DB).some((a) => a.t === 'heroAbility')).toBe(false);
    expect(() => applyAction(used, { t: 'heroAbility', p: 0 }, FIX_DB)).toThrow(/already used/);
  });
});
