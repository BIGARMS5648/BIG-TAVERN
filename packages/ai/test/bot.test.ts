import { describe, expect, it } from 'vitest';
import { testContent } from '@big-tavern/content/testing';
import { applyIntent, closeOpening, countBoard, createMatch, createRng, FILL_COLS, recipeKey } from '@big-tavern/sim';
import type { Intent, MatchState, PlayerState, Star, UnitInstance } from '@big-tavern/sim';
import { pickOpening, planPrep } from '../src/index';
import {
  boardLayout,
  buyScore,
  DEFENSIVE_COMPONENTS,
  focusTraits,
  levelTarget,
  OFFENSIVE_COMPONENTS,
  reserveGold,
  unitValue,
} from '../src/bot';
import { playReference } from './loop';

const db = testContent();

describe('component map', () => {
  it('the bot sorts every db component into exactly one of its two lists (no missing, no extra ids)', () => {
    const all = [...OFFENSIVE_COMPONENTS, ...DEFENSIVE_COMPONENTS];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...db.components].sort());
  });
});

// ---------------------------------------------------------------- fixtures

function unit(iid: number, unitId: string, star: Star = 1, items: string[] = []): UnitInstance {
  return { iid, unitId, star, items };
}

type Setup = {
  stage?: number;
  round?: number;
  hp?: number;
  gold?: number;
  level?: number;
  board?: { row: number; col: number; u: UnitInstance }[];
  bench?: (UnitInstance | null)[];
  shop?: (string | null)[];
  items?: string[];
};

/** A two-seat match in prep with seat 0 replaced by the setup (everything else empty). */
function prepState(o: Setup, seed = 1): { s: MatchState; p: PlayerState } {
  const s = createMatch({ seats: 2, seed }, db);
  closeOpening(s, db);
  s.stage = o.stage ?? 1;
  s.round = o.round ?? 2;
  s.nextIid = 10_000;
  const p = s.players[0]!;
  p.hp = o.hp ?? 100;
  p.gold = o.gold ?? 0;
  p.level = o.level ?? 1;
  p.xp = 0;
  p.board = Array.from({ length: 4 }, () => Array.from({ length: 7 }, () => null));
  for (const { row, col, u } of o.board ?? []) p.board[row]![col] = u;
  p.bench = Array.from({ length: 9 }, (_, i) => o.bench?.[i] ?? null);
  p.shop = Array.from({ length: 5 }, (_, i) => o.shop?.[i] ?? null);
  p.items = [...(o.items ?? [])];
  return { s, p };
}

/** Plans for seat 0 and applies the plan to the state, every intent required to be accepted. */
function play(s: MatchState): Intent[] {
  const plan = planPrep(s, 0, db, createRng(99));
  for (const intent of plan) expect(applyIntent(s, 0, intent, db)).toEqual({ ok: true });
  return plan;
}

function ofKind<K extends Intent['kind']>(plan: Intent[], kind: K): Extract<Intent, { kind: K }>[] {
  return plan.filter((i): i is Extract<Intent, { kind: K }> => i.kind === kind);
}

function boardIids(p: PlayerState): (number | null)[][] {
  return p.board.map((row) => row.map((u) => u?.iid ?? null));
}

// ---------------------------------------------------------------- acceptance

describe('planPrep on states from bot matches', () => {
  it('returns only intents applyIntent accepts in at least 90% of 200 sampled states', () => {
    const states: { s: MatchState; seat: number }[] = [];
    for (const seed of [101, 102, 103]) {
      playReference(seed, 8, db, (s, seat) => states.push({ s: JSON.parse(JSON.stringify(s)) as MatchState, seat }));
    }
    createRng(42).shuffle(states);
    const sample = states.slice(0, 200);
    expect(sample).toHaveLength(200);

    let clean = 0;
    const kinds = new Set<string>();
    for (const { s, seat } of sample) {
      const plan = planPrep(s, seat, db, createRng(seat + 1));
      let allAccepted = true;
      for (const intent of plan) {
        kinds.add(intent.kind);
        if (!applyIntent(s, seat, intent, db).ok) allAccepted = false;
      }
      if (allAccepted) clean += 1;
    }
    expect(clean).toBeGreaterThanOrEqual(180);
    expect([...kinds]).toEqual(expect.arrayContaining(['buy', 'buyXp', 'move', 'equip', 'refresh', 'sell']));
  }, 120_000);

  it('leaves the given state untouched, match rng included', () => {
    const { s } = prepState({
      stage: 3,
      round: 3,
      hp: 30,
      gold: 40,
      level: 6,
      bench: [unit(1, 'test-gw-shieldbearer-1')],
      items: ['iron-blade'],
    });
    const before = JSON.stringify(s);
    const plan = planPrep(s, 0, db, createRng(5));
    expect(ofKind(plan, 'refresh').length).toBeGreaterThan(0);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('plans nothing outside prep or for an eliminated seat', () => {
    const opening = createMatch({ seats: 2, seed: 3 }, db);
    expect(planPrep(opening, 0, db, createRng(1))).toEqual([]);
    const { s } = prepState({ gold: 20, shop: ['test-gw-shieldbearer-1'] });
    s.players[1]!.alive = false;
    expect(planPrep(s, 1, db, createRng(1))).toEqual([]);
  });
});

// ---------------------------------------------------------------- opening

describe('pickOpening', () => {
  it('draws uniformly over the offer from the bot rng and never touches the match', () => {
    const s = createMatch({ seats: 2, seed: 5 }, db);
    const before = JSON.stringify(s);
    const seen = new Set<number>();
    for (let i = 1; i <= 60; i++) {
      const index = pickOpening(s, 1, db, createRng(i));
      expect(index).toBe(createRng(i).int(3));
      seen.add(index);
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
    expect(JSON.stringify(s)).toBe(before);
  });
});

// ---------------------------------------------------------------- heuristics

describe('focusTraits', () => {
  it('sums unit cost per trait over board and bench, ties by trait id ascending', () => {
    const { p } = prepState({
      board: [{ row: 0, col: 3, u: unit(1, 'test-ew-shieldbearer-4') }],
      bench: [unit(2, 'test-gw-artillery-4')],
    });
    // artillery, elderwood, gearworks and shieldbearer all sum to 4
    expect(focusTraits(p, db)).toEqual(['artillery', 'elderwood']);
  });

  it('counts one per instance whatever the star', () => {
    const { p } = prepState({
      bench: [unit(1, 'test-ff-blademaster-1', 3), unit(2, 'test-gw-commander-2')],
    });
    expect(focusTraits(p, db)).toEqual(['commander', 'gearworks']);
    const { p: q } = prepState({
      bench: [unit(1, 'test-ff-marksman-1'), unit(2, 'test-ff-marksman-1'), unit(3, 'test-ff-marksman-1'), unit(4, 'test-gw-commander-2')],
    });
    expect(focusTraits(q, db)).toEqual(['frostfang', 'marksman']);
  });

  it('has fewer than two traits when fewer are owned', () => {
    expect(focusTraits(prepState({}).p, db)).toEqual([]);
  });
});

describe('levelTarget', () => {
  it('is the latest milestone at or before the round, none before 2-1', () => {
    const cases: [number, number, number | null][] = [
      [1, 2, null],
      [1, 4, null],
      [2, 1, 4],
      [2, 4, 4],
      [2, 5, 5],
      [3, 1, 5],
      [3, 2, 6],
      [3, 7, 6],
      [4, 1, 7],
      [4, 7, 7],
      [5, 1, 8],
      [9, 7, 8],
    ];
    for (const [stage, round, level] of cases) expect(levelTarget(stage, round), `${stage}-${round}`).toBe(level);
  });
});

describe('reserveGold', () => {
  it('is 0 under 40 hp, else 0 in stage 1, 30 in stage 2 and 50 from stage 3', () => {
    expect(reserveGold(39, 4)).toBe(0);
    expect(reserveGold(40, 1)).toBe(0);
    expect(reserveGold(40, 2)).toBe(30);
    expect(reserveGold(100, 3)).toBe(50);
    expect(reserveGold(100, 6)).toBe(50);
  });
});

describe('buyScore and unitValue', () => {
  it('scores +3 for an owned copy (any star), +2 for a focus trait, +1 for cost >= stage - 1', () => {
    const { p } = prepState({ bench: [unit(1, 'test-gw-shieldbearer-1', 2)] });
    const focus = focusTraits(p, db);
    expect(focus).toEqual(['gearworks', 'shieldbearer']);
    expect(buyScore(p, 'test-gw-shieldbearer-1', 2, focus, db)).toBe(6);
    expect(buyScore(p, 'test-gw-artillery-1', 2, focus, db)).toBe(3);
    expect(buyScore(p, 'test-ew-shieldbearer-4', 2, focus, db)).toBe(3);
    expect(buyScore(p, 'test-ff-marksman-1', 2, focus, db)).toBe(1);
    expect(buyScore(p, 'test-ff-marksman-1', 4, focus, db)).toBe(0);
    expect(buyScore(p, 'test-ba-sage-3', 4, focus, db)).toBe(1);
  });

  it('values a unit at cost x star x 10 + 5 per focus trait', () => {
    expect(unitValue(unit(1, 'test-gw-commander-2', 2), ['commander', 'gearworks'], db)).toBe(50);
    expect(unitValue(unit(1, 'test-gw-commander-2', 1), ['gearworks', 'sage'], db)).toBe(25);
    expect(unitValue(unit(1, 'test-ff-marksman-1', 3), [], db)).toBe(30);
  });
});

describe('planPrep steps', () => {
  it('buys xp toward the level target while gold - 4 stays at or above the reserve', () => {
    const rich = prepState({ stage: 2, round: 5, level: 3, gold: 50 });
    expect(play(rich.s)).toEqual(Array.from({ length: 4 }, () => ({ kind: 'buyXp' })));
    expect(rich.p.level).toBe(5);
    expect(rich.p.gold).toBe(34);

    const poorer = prepState({ stage: 2, round: 5, level: 3, gold: 40 });
    expect(play(poorer.s)).toEqual([{ kind: 'buyXp' }, { kind: 'buyXp' }]);
    expect(poorer.p.gold).toBe(32);

    const early = prepState({ stage: 1, round: 4, level: 2, gold: 40 });
    expect(ofKind(play(early.s), 'buyXp')).toEqual([]);
  });

  it('buys shop slots in order that score at least 2 and keep the reserve', () => {
    const { s } = prepState({
      stage: 2,
      round: 2,
      level: 4,
      gold: 33,
      bench: [unit(1, 'test-gw-shieldbearer-1')],
      shop: ['test-gw-shieldbearer-1', 'test-gw-commander-2', 'test-ff-bard-2', 'test-gw-artillery-4', null],
    });
    // slot 2 scores 1; slot 3 scores 3 but would leave 26 < 30
    expect(ofKind(play(s), 'buy')).toEqual([
      { kind: 'buy', slot: 0 },
      { kind: 'buy', slot: 1 },
    ]);
  });

  it('buys onto a full bench only to complete a combine', () => {
    const { s, p } = prepState({
      gold: 10,
      bench: [
        unit(1, 'test-ff-marksman-1'),
        unit(2, 'test-ff-marksman-1'),
        unit(3, 'test-gw-shieldbearer-1'),
        unit(4, 'test-gw-artillery-1'),
        unit(5, 'test-ew-duelist-1'),
        unit(6, 'test-ff-blademaster-1'),
        unit(7, 'test-ba-blademaster-1'),
        unit(8, 'test-gw-commander-2'),
        unit(9, 'test-ew-sage-2'),
      ],
      shop: ['test-ew-duelist-1', 'test-ff-marksman-1'],
    });
    const plan = play(s);
    expect(ofKind(plan, 'buy')).toEqual([{ kind: 'buy', slot: 1 }]);
    expect(ofKind(plan, 'sell')).toEqual([]);
    expect([...p.board.flat(), ...p.bench].some((u) => u?.unitId === 'test-ff-marksman-1' && u.star === 2)).toBe(true);
  });

  it('refreshes under 40 hp while gold - 2 stays at or above 4, at most 10 times', () => {
    const broke = prepState({ stage: 3, round: 3, level: 6, hp: 30, gold: 20 });
    expect(play(broke.s)).toEqual(Array.from({ length: 8 }, () => ({ kind: 'refresh' })));
    expect(broke.p.gold).toBe(4);

    const capped = prepState({ stage: 3, round: 3, level: 6, hp: 30, gold: 40 });
    expect(play(capped.s)).toEqual(Array.from({ length: 10 }, () => ({ kind: 'refresh' })));

    const healthy = prepState({ stage: 3, round: 3, level: 6, hp: 40, gold: 40 });
    expect(ofKind(play(healthy.s), 'refresh')).toEqual([]);
  });

  it('rebuys after each refresh', () => {
    const { s } = prepState({ stage: 3, round: 3, level: 6, hp: 30, gold: 40, bench: [unit(1, 'test-gw-shieldbearer-1')] });
    const plan = play(s);
    const firstRefresh = plan.findIndex((i) => i.kind === 'refresh');
    expect(firstRefresh).toBeGreaterThanOrEqual(0);
    expect(plan.slice(firstRefresh).some((i) => i.kind === 'buy')).toBe(true);
  });

  it('sells the lowest-value unpaired bench unit when the bench is full, ties lowest iid', () => {
    const { s } = prepState({
      bench: [
        unit(1, 'test-gw-artillery-4'),
        unit(2, 'test-ff-marksman-1'),
        unit(3, 'test-ff-marksman-1'),
        unit(9, 'test-ba-blademaster-1'),
        unit(5, 'test-ew-duelist-1'),
        unit(6, 'test-gw-commander-2'),
        unit(7, 'test-ew-sage-2'),
        unit(8, 'test-ba-sage-3'),
        unit(4, 'test-ff-bard-2'),
      ],
    });
    // focus gearworks (6) and sage (5); the 10-value units are the marksman pair, iid 9 and iid 5
    expect(ofKind(play(s), 'sell')).toEqual([{ kind: 'sell', from: { zone: 'bench', slot: 4 } }]);
  });

  it('sells nothing when every bench unit has another owned copy', () => {
    const { s } = prepState({
      board: [{ row: 0, col: 3, u: unit(20, 'test-gw-artillery-4') }],
      bench: [
        unit(21, 'test-gw-artillery-4'),
        unit(1, 'test-ff-marksman-1'),
        unit(2, 'test-ff-marksman-1'),
        unit(3, 'test-ew-duelist-1'),
        unit(4, 'test-ew-duelist-1'),
        unit(5, 'test-ba-blademaster-1', 2),
        unit(6, 'test-ba-blademaster-1', 2),
        unit(7, 'test-gw-shieldbearer-1'),
        unit(8, 'test-gw-shieldbearer-1'),
      ],
    });
    expect(ofKind(play(s), 'sell')).toEqual([]);
  });

  it('puts the top `level` units on the board: front from row 0, back from row 3, centre first', () => {
    const { s, p } = prepState({
      level: 3,
      board: [{ row: 2, col: 5, u: unit(4, 'test-ff-marksman-1') }],
      bench: [unit(1, 'test-gw-artillery-4'), unit(2, 'test-ew-shieldbearer-4'), unit(3, 'test-ff-blademaster-1')],
    });
    // focus artillery + elderwood: iids 1 and 2 are worth 45; iid 3 beats iid 4 (both 10) on iid
    const plan = play(s);
    expect(plan.every((i) => i.kind === 'move')).toBe(true);
    const expected: (number | null)[][] = Array.from({ length: 4 }, () => Array.from({ length: 7 }, () => null));
    expected[0]![3] = 2;
    expected[0]![2] = 3;
    expected[3]![3] = 1;
    expect(boardIids(p)).toEqual(expected);
    expect(countBoard(p)).toBe(3);
    expect(p.bench.some((u) => u?.iid === 4)).toBe(true);
  });

  it('sends offensive components to back units, defensive ones to front units, completed items by value', () => {
    const blade = 'iron-blade';
    const sword = db.recipe[recipeKey(blade, blade)]!;
    const { s, p } = prepState({
      level: 4,
      board: [
        { row: 0, col: 3, u: unit(1, 'test-ew-shieldbearer-4') },
        { row: 0, col: 2, u: unit(2, 'test-gw-shieldbearer-1') },
        { row: 3, col: 3, u: unit(3, 'test-gw-artillery-4') },
        { row: 3, col: 2, u: unit(4, 'test-ff-marksman-1') },
      ],
      items: [blade, 'plate-vest', sword, 'star-dust'],
    });
    // focus gearworks + shieldbearer: iids 1 and 3 are worth 45, iid 2 20, iid 4 10
    const plan = play(s);
    expect(plan.every((i) => i.kind === 'equip')).toBe(true);
    const at = (row: number, col: number) => p.board[row]![col]!.items;
    expect(at(3, 3)).toEqual([db.recipe[recipeKey(blade, 'star-dust')]]);
    expect(at(0, 3)).toEqual(['plate-vest', sword]);
    expect(at(0, 2)).toEqual([]);
    expect(at(3, 2)).toEqual([]);
    expect(p.items).toEqual([]);
  });

  it('passes a refused item down its order, then to the rest of the board, else keeps it', () => {
    const sword = db.recipe[recipeKey('iron-blade', 'iron-blade')]!;
    const full = () => [sword, sword, sword];
    const { s, p } = prepState({
      level: 4,
      board: [
        { row: 0, col: 3, u: unit(1, 'test-ew-shieldbearer-4', 1, full()) },
        { row: 0, col: 2, u: unit(2, 'test-gw-shieldbearer-1', 1, full()) },
        { row: 3, col: 3, u: unit(3, 'test-gw-artillery-4', 1, full()) },
        { row: 3, col: 2, u: unit(4, 'test-ff-marksman-1') },
      ],
      items: ['plate-vest'],
    });
    play(s);
    expect(p.board[3]![2]!.items).toEqual(['plate-vest']);

    const kept = prepState({
      level: 1,
      board: [{ row: 0, col: 3, u: unit(1, 'test-ew-shieldbearer-4', 1, full()) }],
      items: ['plate-vest', sword],
    });
    expect(play(kept.s)).toEqual([]);
    expect(kept.p.items).toEqual(['plate-vest', sword]);
    expect(play(prepState({ items: ['iron-blade'] }).s)).toEqual([]);
  });
});

describe('boardLayout', () => {
  it('fills each role in its rows by column order, then overflows into the other rows from row 0', () => {
    const fronts = Array.from({ length: 15 }, (_, i) => unit(i + 1, 'test-gw-shieldbearer-1'));
    const back = unit(100, 'test-gw-artillery-1');
    const layout = boardLayout([...fronts, back], db);
    const hexes = fronts.map((u) => layout.get(u.iid));
    expect(hexes.slice(0, 7)).toEqual(FILL_COLS.map((col) => ({ row: 0, col })));
    expect(hexes.slice(7, 14)).toEqual(FILL_COLS.map((col) => ({ row: 1, col })));
    expect(hexes[14]).toEqual({ row: 2, col: 3 });
    expect(layout.get(100)).toEqual({ row: 3, col: 3 });

    const backs = Array.from({ length: 15 }, (_, i) => unit(i + 1, 'test-gw-artillery-1'));
    const backLayout = boardLayout(backs, db);
    expect(backLayout.get(8)).toEqual({ row: 2, col: 3 });
    expect(backLayout.get(15)).toEqual({ row: 0, col: 3 });
  });
});
