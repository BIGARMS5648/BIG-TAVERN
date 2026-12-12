import { describe, expect, it } from 'vitest';
import { applyAction, createGame, HIDDEN_CARD, HIDDEN_TRAP, legalActions, viewFor, WELCOME_DRINK } from '@big-tavern/engine';
import type { Action, GameState, PlayerId, PlayerView } from '@big-tavern/engine';
import { idOf, scenario } from '@big-tavern/engine/testing';
import { DB, STARTER_DECKS } from '@big-tavern/cards';
import { chooseAction, chooseMulligan, determinize, evaluate } from '../src/index';
import { randomMidGame } from './helpers';

const normal = (s: GameState, seed = 1): Action => chooseAction(viewFor(s, s.active), DB, 'normal', seed);
/** A scenario whose player 0 plays the tavern hero, whose ability needs a friendly minion to target. */
const tavern = () => scenario(DB).hero(0, { heroId: 'hero-tavern' });

describe('chooseAction', () => {
  it('never returns an illegal action', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = randomMidGame(seed);
      for (const level of ['easy', 'normal'] as const) {
        const a = chooseAction(viewFor(s, s.active), DB, level, seed);
        expect(() => applyAction(s, a, DB)).not.toThrow();
      }
    }
  });

  it('takes lethal when it is on the board', () => {
    const s = scenario(DB).hero(1, { hp: 2 }).board(0, ['mc-steam-mender']).build(); // 2/3: its attack is exactly lethal
    const a = chooseAction(viewFor(s, 0), DB, 'normal', 1);
    expect(a).toMatchObject({ t: 'attack', target: 2 });
  });

  it('clears a guard to reach lethal over two attacks', () => {
    // Both trades score the same on the board; the 3/3 stands first, so breaking the tie by board order would
    // send it at the 1/1 guard and leave 2 damage for 3 health. The 2/2 is a plain cog with no 취기 bonus.
    const s = scenario(DB).hero(1, { hp: 3 })
      .board(0, ['tv-pack-peddler', { cardId: 'tok-cog', atk: 2, hp: 2 }])
      .board(1, [{ cardId: 'tok-cog', keywords: ['guard'] }])
      .build();
    const [big, small, guard] = [idOf(s, 0, 'board', 0), idOf(s, 0, 'board', 1), idOf(s, 1, 'board', 0)];
    const first = normal(s);
    expect(first).toEqual({ t: 'attack', p: 0, attacker: small, target: guard });
    expect(normal(applyAction(s, first, DB).state)).toEqual({ t: 'attack', p: 0, attacker: big, target: 2 });
  });

  it('focuses two attacks on a guard that neither attacker can kill alone', () => {
    // One 2/4 hitting the 3/4 guard alone is a loss on the board; the second hit kills it.
    const s = tavern().board(0, ['tv-ledger-noble', 'tv-ledger-noble'])
      .board(1, [{ cardId: 'tv-tavern-bouncer', atk: 3, hp: 4, maxHp: 4 }])
      .build();
    const guard = idOf(s, 1, 'board', 0);
    const first = normal(s);
    expect(first).toMatchObject({ t: 'attack', target: guard });
    const after = applyAction(s, first, DB).state;
    expect(normal(after)).toMatchObject({ t: 'attack', target: guard });
  });

  it('plays a minion onto an empty board when it can afford one', () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['mc-steam-mender']).build();
    expect(normal(s)).toEqual({ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) });
  });

  it('does not pay for an action that does nothing', () => {
    // A full board of cogs played this turn: the machine hero ability would summon into no slot.
    const s = scenario(DB).coins(0, 2).board(0, Array.from({ length: 7 }, () => ({ cardId: 'tok-cog', playedOnTurn: 5 }))).build();
    expect(normal(s)).toEqual({ t: 'endTurn', p: 0 });
  });

  it('decides in under 100 ms on average', () => {
    const views = Array.from({ length: 50 }, (_, i) => {
      const s = randomMidGame(1000 + i);
      return viewFor(s, s.active);
    });
    const start = performance.now();
    for (const [i, v] of views.entries()) chooseAction(v, DB, 'normal', i);
    const average = (performance.now() - start) / views.length;
    expect(average).toBeLessThan(100);
  });
});

describe('normal AI uses the theme mechanics', () => {
  it('bolts a part onto a machine', () => {
    const s = scenario(DB).coins(0, 2).board(0, ['mc-prototype-one']).hand(0, ['mc-copper-shield-plate']).build();
    expect(normal(s)).toEqual({ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 0) });
  });

  it('winds a sleeping machine, not an awake one', () => {
    const s = scenario(DB).coins(0, 1).board(0, ['tok-cog', 'mc-sentry-automaton']).hand(0, ['mc-wind-the-spring'])
      .deck(0, ['mc-cog-bomb']) // the spell draws a card; an empty deck would make that fatigue
      .build();
    expect(normal(s)).toEqual({ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 1) });
  });

  it('borrows only when the coin pays for a card it could not afford', () => {
    const at = (coins: number) => tavern().coins(0, coins).hand(0, ['tv-pack-peddler']).build(); // costs 3
    expect(normal(at(2))).toEqual({ t: 'borrow', p: 0 });
    const s = at(3);
    expect(normal(s)).toEqual({ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) });
  });

  it('spends a tip coin before it borrows one', () => {
    const s = tavern().coins(0, 1).hand(0, [WELCOME_DRINK, 'tv-snake-wine-hunter']).build(); // the hunter costs 2
    expect(normal(s)).toEqual({ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) });
  });

  it('sets a trap face down with spare coins', () => {
    const s = tavern().coins(0, 2).hand(0, ['tv-cellar-trapdoor']).build();
    expect(normal(s)).toEqual({ t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) });
  });

  it('uses the tavern hero ability to make an attack kill', () => {
    const s = tavern().coins(0, 2).board(0, ['mc-steam-mender']).board(1, [{ cardId: 'mc-sentry-automaton', windup: null }]).build();
    const [mender, sentry] = [idOf(s, 0, 'board', 0), idOf(s, 1, 'board', 0)]; // 2/3 against an awake 2/4 guard
    const first = normal(s);
    expect(first).toEqual({ t: 'heroAbility', p: 0, target: mender });
    expect(normal(applyAction(s, first, DB).state)).toEqual({ t: 'attack', p: 0, attacker: mender, target: sentry });
  });
});

describe('mulligan', () => {
  it('normal replaces the cards costing 5 or more, easy keeps everything', () => {
    const s = scenario(DB).hand(0, ['mc-phoenix-furnace', 'mc-cog-bomb', 'mc-unfinished-masterwork', 'tv-head-cook']).build();
    const v = viewFor(s, 0);
    expect(chooseMulligan(v, DB, 'normal')).toEqual([0, 2, 3].map((i) => idOf(s, 0, 'hand', i)));
    expect(chooseMulligan(v, DB, 'easy')).toEqual([]);
  });

  it("answers the mulligan phase with the viewer's own mulligan", () => {
    const m = STARTER_DECKS['machine-starter'];
    const t = STARTER_DECKS['tavern-starter'];
    let replaced = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const s = createGame({ seed, decks: [m.cards, t.cards], heroes: [m.hero, t.hero] }, DB);
      for (const p of [0, 1] as const) {
        const expected = s.players[p].hand.filter((c) => DB.card(c.cardId).cost >= 5).map((c) => c.id);
        replaced += expected.length;
        const a = chooseAction(viewFor(s, p), DB, 'normal', seed);
        expect(a).toEqual({ t: 'mulligan', p, replace: expected });
        expect(() => applyAction(s, a, DB)).not.toThrow();
      }
    }
    expect(replaced).toBeGreaterThan(0);
  });
});

describe('easy AI', () => {
  it('ends the turn about one time in five and otherwise picks uniformly among the other legal actions', () => {
    const s = scenario(DB).coins(0, 3)
      .hand(0, ['mc-steam-mender', 'tv-mug-toss', 'mc-auto-toolbox'])
      .board(0, ['tok-cog']).board(1, ['tok-cog'])
      .build();
    const others = legalActions(s, DB).filter((a) => a.t !== 'endTurn').map((a) => JSON.stringify(a));
    expect(others.length).toBeGreaterThan(5);
    const counts = new Map<string, number>();
    const n = 2000;
    for (let seed = 1; seed <= n; seed++) {
      const key = JSON.stringify(chooseAction(viewFor(s, 0), DB, 'easy', seed));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const ends = counts.get(JSON.stringify({ t: 'endTurn', p: 0 })) ?? 0;
    expect(ends / n).toBeGreaterThan(0.17);
    expect(ends / n).toBeLessThan(0.23);
    const fair = (n - ends) / others.length;
    for (const a of others) expect(counts.get(a) ?? 0, a).toBeGreaterThan(fair * 0.7);
    expect(counts.size).toBe(others.length + 1); // nothing outside the legal list, never concede
  });
});

describe('hidden information', () => {
  it('determinize keeps hidden cards as placeholders that never act, with its own seeded rng', () => {
    const s = scenario(DB).board(0, ['mc-steam-mender']).hand(1, ['tv-mug-toss']).traps(1, ['mc-clamp-trap']).deck(0, ['mc-cog-bomb']).build();
    const v = viewFor(s, 0);
    const d = determinize(v, DB, 9);
    expect('viewer' in d).toBe(false);
    expect(d.players[0].hand).toEqual(v.players[0].hand);
    expect(d.players[1].hand.map((c) => c.cardId)).toEqual([HIDDEN_CARD]);
    expect(d.players[1].traps.map((t) => t.cardId)).toEqual([HIDDEN_TRAP]);
    expect(d.players[0].deck.map((c) => c.cardId)).toEqual([HIDDEN_CARD]);
    expect(determinize(v, DB, 9).rng).toBe(d.rng);
    expect(determinize(v, DB, 10).rng).not.toBe(d.rng);
    // In the real game the clamp trap would freeze the mender and cancel the attack; the placeholder does nothing.
    const after = applyAction(d, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, DB).state;
    expect(after.players[1].traps).toHaveLength(1);
    expect(after.players[1].hp).toBe(28);
    for (const a of legalActions(d, DB)) expect(() => applyAction(d, a, DB)).not.toThrow();
  });

  it('chooses the same action whatever the view hides', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = randomMidGame(seed);
      const me = a.active;
      const foe = (1 - me) as PlayerId;
      const b = structuredClone(a);
      a.players[foe].traps = [{ id: 9001, cardId: 'mc-clamp-trap', setOnTurn: 1 }];
      b.players[foe].traps = [{ id: 9001, cardId: 'tv-cellar-trapdoor', setOnTurn: 1 }];
      b.players[foe].hand = b.players[foe].hand.map((c) => ({ ...c, cardId: 'tv-disguised-dragon' }));
      for (const p of [0, 1] as const) b.players[p].deck = [...b.players[p].deck].reverse().map((c) => ({ ...c, cardId: 'mc-cog-bomb' }));
      b.rng = (a.rng ^ 0x5bd1e995) >>> 0;
      expect(determinize(viewFor(b, me), DB, seed)).toEqual(determinize(viewFor(a, me), DB, seed));
      for (const level of ['easy', 'normal'] as const) {
        expect(chooseAction(viewFor(b, me), DB, level, seed)).toEqual(chooseAction(viewFor(a, me), DB, level, seed));
      }
    }
  });

  it('determinize redacts on its own even when handed an unredacted state', () => {
    const s = randomMidGame(3);
    const foe = (1 - s.active) as PlayerId;
    s.players[foe].traps = [{ id: 9001, cardId: 'mc-clamp-trap', setOnTurn: 1 }];
    const leaky: PlayerView = { ...structuredClone(s), viewer: s.active };
    expect(determinize(leaky, DB, 5)).toEqual(determinize(viewFor(s, s.active), DB, 5));
  });
});

describe('evaluate', () => {
  it('scores a won game +10 000 and a lost one −10 000', () => {
    const s = scenario(DB).hero(1, { hp: 2 }).board(0, ['mc-steam-mender']).build();
    const won = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, DB).state;
    expect(evaluate(won, 0, DB)).toBe(10_000);
    expect(evaluate(won, 1, DB)).toBe(-10_000);
  });
});
