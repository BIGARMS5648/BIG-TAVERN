import { describe, expect, it } from 'vitest';
import type { BattleResult, Outcome, Survivor, TraitLevels } from '../src/battle/types';
import { buildContentDb } from '../src/content/db';
import type { ContentDb, ContentInput, CreepTeam, UnitDef } from '../src/content/types';
import { createRng, deriveSeed } from '../src/core/rng';
import { createMatch } from '../src/match/create';
import { prepIncome } from '../src/match/economy';
import { applyIntent } from '../src/match/intents';
import { pairPlayers } from '../src/match/pairing';
import { poolInvariant } from '../src/match/pool';
import { closeOpening, finishBattles, startBattles } from '../src/match/rounds';
import { runRound } from '../src/match/run';
import type { BattleJob, Loc, MatchState, PlayerState, RoundReport, UnitInstance } from '../src/match/types';
import * as api from '../src/index';
import { FILL_COLS } from '../src/rules';
import { tinyInput } from './fixtures';

// ---------------------------------------------------------------- fixtures

const STAR_COPIES = [1, 3, 9];

function creepTeam(key: string, count: number, star: 1 | 2 | 3 = 1): CreepTeam {
  return {
    key,
    units: Array.from({ length: count }, (_, i) => ({ unitId: 'creep1', local: { row: 0, col: FILL_COLS[i]! }, star })),
  };
}

/**
 * The tiny fixture plus six one-cost guests (distinct openings) and guests at every cost, creep teams
 * for 1-2, 1-3, 1-4, 2-7 and 6-7, and the two traits the match layer reads params from. Those traits
 * are not implemented and no fixture unit carries them, so they only ever appear in crafted results.
 * lootBp [0, 10000, 5000]: level 0 never pays, level 1 always pays.
 */
function roundsDb(mod?: (input: ContentInput) => void): ContentDb {
  const input = tinyInput();
  const base = input.units[0]!;
  const add = (id: string, cost: UnitDef['cost']): void => {
    input.units.push({ ...structuredClone(base), id, name: id, cost, kind: 'guest' });
  };
  for (const id of ['g1c', 'g1d', 'g1e', 'g1f']) add(id, 1);
  add('g2b', 2);
  add('g3b', 3);
  add('g4', 4);
  add('g5', 5);
  input.traits.push(
    {
      id: 'gearworks',
      name: 'gearworks',
      kind: 'faction',
      breakpoints: [2, 4, 6],
      params: { partsPerBattle: [1, 2, 3] },
      text: 'test',
      implemented: false,
    },
    {
      id: 'backalley',
      name: 'backalley',
      kind: 'faction',
      breakpoints: [2, 4, 6],
      params: { lootBp: [0, 10000, 5000] },
      text: 'test',
      implemented: false,
    },
  );
  input.creepTeams.push(
    creepTeam('1-2', 1),
    creepTeam('1-3', 2),
    creepTeam('1-4', 2),
    creepTeam('2-7', 2),
    creepTeam('6-7', 3, 2),
  );
  mod?.(input);
  return buildContentDb(input);
}

function player(s: MatchState, seat: number): PlayerState {
  const p = s.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  return p;
}

/** A match in prep at the given round, every opening offer back in the pool, shops empty, no units. */
function prepAt(seats: number, stage: number, round: number, seed = 1, db = roundsDb()): { s: MatchState; db: ContentDb } {
  const s = createMatch({ seats, seed }, db);
  for (const p of s.players) {
    for (const id of p.opening ?? []) s.pool[id] = (s.pool[id] ?? 0) + 1;
    p.opening = null;
  }
  s.phase = 'prep';
  s.stage = stage;
  s.round = round;
  return { s, db };
}

/** Takes copies out of the pool so the invariant keeps holding. */
function takeCopies(s: MatchState, unitId: string, copies: number): void {
  const left = s.pool[unitId] ?? 0;
  if (left < copies) throw new Error(`pool has ${left} ${unitId}`);
  s.pool[unitId] = left - copies;
}

/** Places a unit directly, taking its copies out of the pool. */
function give(s: MatchState, seat: number, unitId: string, star: 1 | 2 | 3, loc: Loc, items: string[] = []): UnitInstance {
  takeCopies(s, unitId, STAR_COPIES[star - 1]!);
  const u: UnitInstance = { iid: s.nextIid, unitId, star, items };
  s.nextIid += 1;
  const p = player(s, seat);
  if (loc.zone === 'bench') p.bench[loc.slot] = u;
  else p.board[loc.row]![loc.col] = u;
  return u;
}

function setShop(s: MatchState, seat: number, ids: (string | null)[]): void {
  const p = player(s, seat);
  for (const id of p.shop) if (id !== null) s.pool[id] = (s.pool[id] ?? 0) + 1;
  for (const id of ids) if (id !== null) takeCopies(s, id, 1);
  p.shop = [...ids];
}

function surv(star: 1 | 2 | 3 = 1, summoned = false): Survivor {
  return { iid: null, unitId: 'g1a', star, summoned };
}

function result(outcome: Outcome, s0: Survivor[] = [], s1: Survivor[] = [], t0: TraitLevels = {}, t1: TraitLevels = {}): BattleResult {
  return { outcome, ticks: 0, survivors: [s0, s1], activeTraits: [t0, t1], hash: '' };
}

/** Starts the round's battles and finishes them with crafted results. */
function finishWith(s: MatchState, db: ContentDb, decide: (job: BattleJob) => BattleResult): RoundReport {
  const jobs = startBattles(s, db);
  return finishBattles(s, jobs.map(decide), db);
}

function realB(job: BattleJob): number {
  if (typeof job.b !== 'number') throw new Error(`job ${job.id} is not a real PvP battle`);
  return job.b;
}

function emptyBoard(p: PlayerState): boolean {
  return p.board.every((row) => row.every((u) => u === null)) && p.bench.every((u) => u === null);
}

/** Every alive seat buys every shop slot it can (failures ignored). */
function buyEverything(s: MatchState, db: ContentDb): void {
  for (const p of s.players) {
    if (!p.alive) continue;
    for (let slot = 0; slot < p.shop.length; slot++) applyIntent(s, p.seat, { kind: 'buy', slot }, db);
  }
}

/** A whole match driven by runRound, every seat buying what it can in each prep. */
function playMatch(
  seats: number,
  seed: number,
  db: ContentDb,
  afterRound?: (s: MatchState) => void,
): { s: MatchState; reports: RoundReport[] } {
  const s = createMatch({ seats, seed }, db);
  const reports: RoundReport[] = [];
  while (s.phase !== 'ended') {
    if (reports.length > 100) throw new Error('the match did not end');
    if (s.phase === 'prep') buyEverything(s, db);
    afterRound?.(s);
    reports.push(runRound(s, db));
    afterRound?.(s);
  }
  return { s, reports };
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function countRepeats(pairs: ReturnType<typeof pairPlayers>, recent: Record<number, number[]>): number {
  let n = 0;
  for (const { a, b } of pairs) {
    if (typeof b !== 'number') continue;
    if ((recent[a] ?? []).includes(b) || (recent[b] ?? []).includes(a)) n += 1;
  }
  return n;
}

// ---------------------------------------------------------------- pairing

describe('pairPlayers', () => {
  it('pairs every alive seat exactly once, whatever the input order', () => {
    const pairs = pairPlayers([5, 0, 3, 1], {}, createRng(1));
    expect(pairs).toHaveLength(2);
    const seats = pairs.flatMap(({ a, b }) => [a, b]);
    expect([...seats].sort((x, y) => (x as number) - (y as number))).toEqual([0, 1, 3, 5]);
  });

  it('never repeats a pair over 3 consecutive rounds of 6 seats when that is avoidable', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = createRng(seed);
      const recent: Record<number, number[]> = {};
      const seen = new Set<string>();
      for (let round = 0; round < 3; round++) {
        const pairs = pairPlayers([0, 1, 2, 3, 4, 5], recent, rng);
        expect(pairs).toHaveLength(3);
        for (const { a, b } of pairs) {
          if (typeof b !== 'number') throw new Error('6 seats need no ghost');
          const key = pairKey(a, b);
          expect(seen.has(key), `seed ${seed} round ${round} repeats ${key}`).toBe(false);
          seen.add(key);
          recent[a] = [...(recent[a] ?? []), b].slice(-2);
          recent[b] = [...(recent[b] ?? []), a].slice(-2);
        }
      }
    }
  });

  it('takes a pairing with the fewest repeats when none is repeat-free', () => {
    // {0-1, 2-3} repeats twice; {0-2, 1-3} and {0-3, 1-2} once each.
    const recent = { 0: [1, 2], 3: [0, 2] };
    for (let seed = 1; seed <= 20; seed++) {
      const pairs = pairPlayers([0, 1, 2, 3], recent, createRng(seed));
      expect(countRepeats(pairs, recent)).toBe(1);
    }
  });

  it('with an odd count, the leftover fights a ghost of another alive seat', () => {
    const alive = [0, 2, 4, 6, 7];
    for (let seed = 1; seed <= 20; seed++) {
      const pairs = pairPlayers(alive, {}, createRng(seed));
      expect(pairs).toHaveLength(3);
      const ghosts = pairs.filter(({ b }) => typeof b !== 'number');
      expect(ghosts).toHaveLength(1);
      const ghost = pairs[2]!;
      expect(ghost).toBe(ghosts[0]);
      const owner = (ghost.b as { ghostOf: number }).ghostOf;
      expect(alive).toContain(owner);
      expect(owner).not.toBe(ghost.a);
      const real = pairs.slice(0, 2).flatMap(({ a, b }) => [a, b as number]);
      expect([...real, ghost.a].sort((x, y) => x - y)).toEqual(alive);
    }
  });

  it('is a pure function of the rng state', () => {
    const recent = { 1: [2], 4: [0, 3] };
    expect(pairPlayers([0, 1, 2, 3, 4], recent, createRng(9))).toEqual(pairPlayers([0, 1, 2, 3, 4], recent, createRng(9)));
  });

  it('throws with fewer than 2 alive seats', () => {
    expect(() => pairPlayers([3], {}, createRng(1))).toThrow();
  });
});

// ---------------------------------------------------------------- opening and the start of prep

describe('closeOpening and the start of prep', () => {
  it('auto-picks index 0 for seats that did not pick, then starts prep for 1-2', () => {
    const db = roundsDb();
    const s = createMatch({ seats: 3, seed: 4 }, db);
    const offers = s.players.map((p) => [...(p.opening ?? [])]);
    expect(applyIntent(s, 1, { kind: 'pickOpening', index: 2 }, db)).toEqual({ ok: true });
    closeOpening(s, db);
    expect(s.phase).toBe('prep');
    expect([s.stage, s.round]).toEqual([1, 2]);
    expect(s.pending).toBeNull();
    const picked = [offers[0]![0], offers[1]![2], offers[2]![0]];
    for (const p of s.players) {
      expect(p.opening).toBeNull();
      expect(p.bench[0]?.unitId).toBe(picked[p.seat]);
      expect(p.gold).toBe(2); // BASE_INCOME 1-2, no interest or streak in stage 1
      expect([p.level, p.xp]).toEqual([2, 0]); // AUTO_XP 2 covers XP_TO_NEXT[0] = 2
      expect(p.shop.every((id) => id !== null)).toBe(true);
    }
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('income at 2-1 for 37 gold and a 4-loss streak is 5 + 3 + 2 = +10', () => {
    expect(prepIncome({ gold: 37, streak: -4, lastWonPvp: false }, 2, 1)).toBe(10);
  });

  it('interest and streak are taken from the gold before this prep (after creep loot)', () => {
    const { s, db } = prepAt(2, 1, 4);
    Object.assign(player(s, 0), { gold: 34, streak: -4, lastWonPvp: false });
    Object.assign(player(s, 1), { gold: 50, streak: 6, lastWonPvp: true });
    finishWith(s, db, () => result('side0'));
    expect([s.stage, s.round]).toEqual([2, 1]);
    // 34 + 3 (1-4 loot) = 37, then 5 + min(5, 3) + 2 = +10. Interest after income would be 4.
    expect(player(s, 0).gold).toBe(47);
    // 50 + 3 = 53, then 5 + 5 (cap) + 3 + 1 (win bonus) = +14.
    expect(player(s, 1).gold).toBe(67);
  });

  it('a PvP win pays the win bonus once, at the next prep, even when a creep round follows (R37)', () => {
    const { s, db } = prepAt(2, 2, 6);
    for (const p of s.players) Object.assign(p, { gold: 0, streak: 0, lastWonPvp: false });
    let winner = -1;
    finishWith(s, db, (job) => {
      winner = job.a;
      return result('side0', [surv()]);
    });
    const loser = 1 - winner;
    expect([s.stage, s.round]).toEqual([2, 7]);
    // 2-7 prep: base 5, win bonus 1 for the winner only.
    expect(player(s, winner).gold).toBe(6);
    expect(player(s, loser).gold).toBe(5);
    expect(player(s, winner).lastWonPvp).toBe(false);
    // The creep round: whatever its result, the 3-1 prep pays no bonus.
    for (const p of s.players) p.gold = 0;
    finishWith(s, db, () => result('side1', [], [surv()]));
    expect([s.stage, s.round]).toEqual([3, 1]);
    expect(player(s, winner).gold).toBe(player(s, loser).gold);
    expect(player(s, winner).lastWonPvp).toBe(false);
  });

  it('a creep round after a PvP loss pays no win bonus', () => {
    const { s, db } = prepAt(2, 2, 6);
    for (const p of s.players) Object.assign(p, { gold: 0, streak: 0, lastWonPvp: true });
    finishWith(s, db, () => result('draw'));
    // A draw is not a win: the 2-7 prep paid base income only.
    for (const p of s.players) expect(p.gold).toBe(5);
    for (const p of s.players) p.gold = 0;
    finishWith(s, db, () => result('side0', [surv()]));
    expect(player(s, 0).gold).toBe(player(s, 1).gold);
  });

  it('stage 1 pays the base income only', () => {
    const { s, db } = prepAt(2, 1, 2);
    Object.assign(player(s, 0), { gold: 30, streak: -5 });
    finishWith(s, db, () => result('side0'));
    expect([s.stage, s.round]).toEqual([1, 3]);
    expect(player(s, 0).gold).toBe(32); // 1-2 loot has no gold; BASE_INCOME 1-3 = 2
  });

  it('a locked shop is kept once, then unlocked and rolled again', () => {
    const db = roundsDb();
    const s = createMatch({ seats: 2, seed: 2 }, db);
    closeOpening(s, db);
    // Cost-3 guests cannot roll at levels 2-3, so seeing them again means the shop was kept.
    const locked = ['g3', 'g3b', null, null, null];
    setShop(s, 0, locked);
    expect(applyIntent(s, 0, { kind: 'lock', locked: true }, db)).toEqual({ ok: true });
    finishWith(s, db, () => result('side0'));
    expect([s.stage, s.round]).toEqual([1, 3]);
    expect(player(s, 0).shop).toEqual(locked);
    expect(player(s, 0).locked).toBe(false);
    finishWith(s, db, () => result('side0'));
    expect(player(s, 0).level).toBe(3);
    expect(player(s, 0).shop.every((id) => id !== null && id !== 'g3' && id !== 'g3b')).toBe(true);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('AUTO_XP levels up at the start of prep and does nothing at level 10', () => {
    const { s, db } = prepAt(2, 2, 7);
    Object.assign(player(s, 0), { level: 4, xp: 9 }); // 9 + 2 covers XP_TO_NEXT[3] = 10
    Object.assign(player(s, 1), { level: 10, xp: 0 });
    finishWith(s, db, () => result('side0'));
    expect([player(s, 0).level, player(s, 0).xp]).toEqual([5, 1]);
    expect([player(s, 1).level, player(s, 1).xp]).toEqual([10, 0]);
  });
});

// ---------------------------------------------------------------- startBattles

describe('startBattles', () => {
  it('auto-fills each board front row first, centre outward, up to the level', () => {
    const { s, db } = prepAt(2, 2, 1);
    const p0 = player(s, 0);
    p0.level = 3;
    const x = give(s, 0, 'g2', 1, { zone: 'board', row: 0, col: 3 }, ['a']);
    const u1 = give(s, 0, 'g1a', 1, { zone: 'bench', slot: 1 });
    const u2 = give(s, 0, 'g1b', 1, { zone: 'bench', slot: 4 });
    const u3 = give(s, 0, 'g1c', 1, { zone: 'bench', slot: 6 });
    const p1 = player(s, 1);
    p1.level = 9;
    const bench1 = ['g1a', 'g1b', 'g1c', 'g1d', 'g1e', 'g1f', 'g2', 'g2b', 'g3'].map((id, slot) =>
      give(s, 1, id, 1, { zone: 'bench', slot }),
    );
    const jobs = startBattles(s, db);

    expect(p0.board[0]![2]).toBe(u1);
    expect(p0.board[0]![4]).toBe(u2);
    expect(p0.bench[6]).toBe(u3);
    expect(p0.bench.filter((u) => u !== null)).toEqual([u3]);
    const expected1 = [...FILL_COLS.map((col) => ({ row: 0, col })), { row: 1, col: 3 }, { row: 1, col: 2 }];
    expected1.forEach(({ row, col }, i) => expect(p1.board[row]![col]).toBe(bench1[i]));
    expect(p1.bench.every((u) => u === null)).toBe(true);

    // The side lists the board in row-major order, local = the board hex, items copied.
    const job = jobs[0]!;
    const side0 = job.input.sides[job.a === 0 ? 0 : 1];
    expect(side0.units.map((u) => [u.iid, u.local.row, u.local.col])).toEqual([
      [u1.iid, 0, 2],
      [x.iid, 0, 3],
      [u2.iid, 0, 4],
    ]);
    const placedX = side0.units[1]!;
    expect(placedX.items).toEqual(['a']);
    expect(placedX.items).not.toBe(x.items);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('creep rounds pit every alive seat against the creep team', () => {
    const { s, db } = prepAt(3, 1, 3);
    player(s, 1).alive = false;
    player(s, 1).placement = 3;
    player(s, 2).gearParts = 4;
    const jobs = startBattles(s, db);
    expect(jobs.map((j) => [j.id, j.a, j.b])).toEqual([
      [0, 0, 'creeps'],
      [1, 2, 'creeps'],
    ]);
    const creeps = jobs[1]!.input.sides[1];
    expect(creeps.gearParts).toBe(0);
    expect(creeps.units).toEqual([
      { iid: -1, unitId: 'creep1', star: 1, items: [], local: { row: 0, col: 3 } },
      { iid: -2, unitId: 'creep1', star: 1, items: [], local: { row: 0, col: 2 } },
    ]);
    expect(jobs[1]!.input.sides[0].gearParts).toBe(4);
    for (const job of jobs) {
      expect(job.input.seed).toBe(deriveSeed(s.seed, 1, 3, job.id));
      expect(job.input.stage).toBe(1);
    }
    expect(s.phase).toBe('battle');
    expect(s.pending).toEqual(jobs.map(({ id, a, b }) => ({ id, a, b })));
  });

  it('later creep rounds reuse the team of that round from the highest earlier stage', () => {
    const db = roundsDb();
    const at = (stage: number): BattleJob[] => startBattles(prepAt(2, stage, 7, 1, db).s, db);
    expect(at(3)[0]!.input.sides[1].units).toHaveLength(2); // 2-7
    const late = at(7)[0]!.input.sides[1].units; // 6-7
    expect(late.map((u) => [u.iid, u.star])).toEqual([
      [-1, 2],
      [-2, 2],
      [-3, 2],
    ]);
    const none = roundsDb((input) => {
      input.creepTeams = input.creepTeams.filter((t) => !t.key.endsWith('-7'));
    });
    const { s } = prepAt(2, 3, 7, 1, none);
    expect(() => startBattles(s, none)).toThrow(/creep team/);
    expect(s.phase).toBe('prep');
  });

  it('PvP battles derive their seeds from the match seed, stage, round and job id', () => {
    const { s, db } = prepAt(4, 3, 2, 77);
    const jobs = startBattles(s, db);
    expect(jobs).toHaveLength(2);
    for (const job of jobs) {
      expect(job.input.seed).toBe(deriveSeed(77, 3, 2, job.id));
      expect(job.input.stage).toBe(3);
    }
  });

  it('throws on a gearParts value that is not a non-negative integer, changing nothing', () => {
    for (const bad of [-1, 1.5]) {
      const { s, db } = prepAt(2, 2, 1);
      give(s, 0, 'g1a', 1, { zone: 'bench', slot: 0 });
      player(s, 1).gearParts = bad;
      const before = JSON.stringify(s);
      expect(() => startBattles(s, db)).toThrow(/gearParts/);
      expect(JSON.stringify(s)).toBe(before);
    }
  });
});

// ---------------------------------------------------------------- finishBattles

describe('finishBattles', () => {
  it('a PvP loss costs stage damage plus the winner’s surviving non-summoned stars', () => {
    const { s, db } = prepAt(2, 3, 1);
    Object.assign(player(s, 0), { streak: 2, lastWonPvp: false });
    Object.assign(player(s, 1), { streak: 3, lastWonPvp: true });
    // Seat 0 wins with a 2-star, a 1-star and a summon standing: 5 + 3.
    const report = finishWith(s, db, (job) =>
      job.a === 0 ? result('side0', [surv(2), surv(1), surv(1, true)]) : result('side1', [], [surv(2), surv(1), surv(1, true)]),
    );
    expect(report.outcomes).toEqual([
      { seat: 0, result: 'win', damage: 0 },
      { seat: 1, result: 'loss', damage: 8 },
    ]);
    expect([report.stage, report.round, report.ended, report.eliminated]).toEqual([3, 1, false, []]);
    // The bonus flag is paid and cleared by the prep that finishBattles opens (R37).
    expect(player(s, 0)).toMatchObject({ hp: 100, streak: 3, lastWonPvp: false });
    expect(player(s, 1)).toMatchObject({ hp: 92, streak: -1, lastWonPvp: false });
  });

  it('a draw damages both players by the other side’s survivors and extends loss streaks', () => {
    const { s, db } = prepAt(2, 3, 1);
    for (const p of s.players) Object.assign(p, { streak: -2, lastWonPvp: true });
    let job: BattleJob | null = null;
    finishWith(s, db, (j) => {
      job = j;
      return result('draw', [surv(2), surv(1), surv(1, true)], [surv(1)]);
    });
    const j = job as unknown as BattleJob;
    expect(player(s, j.a).hp).toBe(94); // 5 + 1
    expect(player(s, realB(j)).hp).toBe(92); // 5 + 3
    for (const p of s.players) expect(p).toMatchObject({ streak: -3, lastWonPvp: false });
  });

  it('a creep loss or draw costs one hp per surviving creep and leaves streaks alone', () => {
    const { s, db } = prepAt(3, 2, 7);
    const before = s.players.map((p, i) => Object.assign(p, { streak: [3, -2, 0][i]!, lastWonPvp: false }));
    const snapshot = before.map((p) => [p.streak, p.lastWonPvp]);
    const report = finishWith(s, db, (job) =>
      [result('side1', [], [surv(1), surv(2), surv(1, true)]), result('draw', [surv()], [surv(3)]), result('side0', [surv()])][
        job.a
      ]!,
    );
    expect(report.outcomes).toEqual([
      { seat: 0, result: 'loss', damage: 2 },
      { seat: 1, result: 'draw', damage: 1 },
      { seat: 2, result: 'win', damage: 0 },
    ]);
    expect(s.players.map((p) => p.hp)).toEqual([98, 99, 100]);
    expect(s.players.map((p) => [p.streak, p.lastWonPvp])).toEqual(snapshot);
  });

  it('3 alive: one ghost battle; its owner is untouched by it (hp, streak, parts, opponents, loot)', () => {
    const { s, db } = prepAt(3, 2, 1, 5);
    for (const p of s.players) {
      p.gearParts = 4;
      give(s, p.seat, ['g1a', 'g1b', 'g2'][p.seat]!, 1, { zone: 'board', row: 0, col: p.seat });
    }
    const jobs = startBattles(s, db);
    expect(jobs).toHaveLength(2);
    const ghostJob = jobs.find((j) => typeof j.b === 'object');
    const realJob = jobs.find((j) => typeof j.b === 'number');
    if (ghostJob === undefined || realJob === undefined) throw new Error('expected one ghost and one real battle');
    const leftover = ghostJob.a;
    const owner = (ghostJob.b as { ghostOf: number }).ghostOf;
    const opponent = realJob.a === owner ? realB(realJob) : realJob.a;
    expect([realJob.a, realB(realJob)]).toContain(owner);
    // The ghost side is a copy of the owner's board and parts.
    expect(ghostJob.input.sides[1]).toEqual(realJob.input.sides[realJob.a === owner ? 0 : 1]);

    const ghostTraits = { gearworks: 2, backalley: 1 };
    const results = jobs.map((j) =>
      j === ghostJob
        ? result('side1', [], [surv(2), surv(1)], {}, ghostTraits)
        : j.a === owner
          ? result('side0', [surv(2)])
          : result('side1', [], [surv(2)]),
    );
    const report = finishBattles(s, results, db);

    expect(report.outcomes).toEqual(
      [
        { seat: owner, result: 'win', damage: 0 },
        { seat: opponent, result: 'loss', damage: 4 },
        { seat: leftover, result: 'loss', damage: 5 },
      ].sort((x, y) => x.seat - y.seat),
    );
    expect(player(s, owner)).toMatchObject({ hp: 100, streak: 1, lastWonPvp: false, gearParts: 4, items: [] });
    expect(player(s, owner).recentOpponents).toEqual([opponent]);
    expect(player(s, opponent).recentOpponents).toEqual([owner]);
    expect(player(s, leftover)).toMatchObject({ hp: 95, streak: -1, lastWonPvp: false, gearParts: 4 });
    expect(player(s, leftover).recentOpponents).toEqual([owner]);
  });

  it('recentOpponents keep the last 2 opponents', () => {
    const { s, db } = prepAt(2, 2, 1);
    player(s, 0).recentOpponents = [7, 8];
    finishWith(s, db, () => result('draw'));
    expect(player(s, 0).recentOpponents).toEqual([8, 1]);
    expect(player(s, 1).recentOpponents).toEqual([0]);
  });

  it('gearworks adds partsPerBattle[level] to each player whose own side had it active', () => {
    const { s, db } = prepAt(2, 2, 1);
    let job: BattleJob | null = null;
    finishWith(s, db, (j) => {
      job = j;
      return result('side1', [], [], { gearworks: 1 }, { gearworks: 0 });
    });
    const j = job as unknown as BattleJob;
    expect(player(s, j.a).gearParts).toBe(2);
    expect(player(s, realB(j)).gearParts).toBe(1);

    const creeps = prepAt(2, 2, 7);
    finishWith(creeps.s, creeps.db, (c) => result('side1', [], [], c.a === 0 ? { gearworks: 2 } : {}, { gearworks: 2 }));
    expect(creeps.s.players.map((p) => p.gearParts)).toEqual([3, 0]);
  });

  it('backalley: a PvP winner with the trait rolls lootBp[level] for one component', () => {
    const run = (winnerLevel: number): { winner: PlayerState; loser: PlayerState; db: ContentDb } => {
      const { s, db } = prepAt(2, 2, 1);
      let job: BattleJob | null = null;
      finishWith(s, db, (j) => {
        job = j;
        return result('side0', [], [], { backalley: winnerLevel }, { backalley: 1 });
      });
      const j = job as unknown as BattleJob;
      return { winner: player(s, j.a), loser: player(s, realB(j)), db };
    };
    const always = run(1); // lootBp[1] = 10000
    expect(always.winner.items).toHaveLength(1);
    expect(always.db.components).toContain(always.winner.items[0]);
    expect(always.loser.items).toEqual([]);
    const never = run(0); // lootBp[0] = 0
    expect(never.winner.items).toEqual([]);
  });

  it('creep rounds give every alive player exactly the listed loot', () => {
    // [stage, round, components, gold after the loot and the next prep's income]
    const cases: [number, number, number, number][] = [
      [1, 2, 1, 0 + 2],
      [1, 3, 1, 2 + 3],
      [1, 4, 1, 3 + 5],
      [2, 7, 2, 3 + 5],
      [3, 7, 2, 3 + 5],
      [4, 7, 2, 5 + 5],
      [6, 7, 2, 5 + 5],
      [8, 7, 2, 5 + 5],
    ];
    for (const [stage, round, components, gold] of cases) {
      const { s, db } = prepAt(3, stage, round);
      // backalley on the winning side never rolls in a creep round.
      finishWith(s, db, () => result('side0', [], [], { backalley: 1 }));
      for (const p of s.players) {
        expect(p.items, `${stage}-${round}`).toHaveLength(components);
        for (const id of p.items) expect(db.components).toContain(id);
        expect(p.gold, `${stage}-${round}`).toBe(gold);
      }
    }
  });

  it('creep loot past the inventory cap becomes gold', () => {
    const { s, db } = prepAt(2, 2, 7);
    player(s, 0).items = Array.from({ length: 9 }, () => 'a');
    finishWith(s, db, () => result('side0'));
    expect(player(s, 0).items).toHaveLength(10);
    expect(player(s, 0).gold).toBe(3 + 2 + 5); // loot gold, one overflow component, then 3-1 income
  });
});

// ---------------------------------------------------------------- eliminations and the end

describe('eliminations and the end of the match', () => {
  it('places from the worst free place up by hp before damage, ties by the match rng; no loot for them', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const { s, db } = prepAt(6, 2, 7, seed);
      Object.assign(player(s, 5), { alive: false, placement: 6, hp: 0 });
      s.players.slice(0, 5).forEach((p, i) => (p.hp = [2, 2, 1, 100, 100][i]!));
      const report = finishWith(s, db, () => result('side1', [], [surv(), surv()]));
      expect(report.eliminated).toEqual([0, 1, 2]);
      expect(report.ended).toBe(false);
      expect(player(s, 2).placement).toBe(5);
      const tied = [player(s, 0).placement, player(s, 1).placement];
      expect([...tied].sort()).toEqual([3, 4]);
      orders.add(tied.join(','));
      for (const seat of [0, 1, 2]) expect(player(s, seat)).toMatchObject({ alive: false, hp: 0, items: [] });
      for (const seat of [3, 4]) expect(player(s, seat)).toMatchObject({ alive: true, placement: null, hp: 98 });
      for (const seat of [3, 4]) expect(player(s, seat).items).toHaveLength(2);
      expect([s.phase, s.stage, s.round]).toEqual(['prep', 3, 1]);
      expect(poolInvariant(s, db)).toBe(true);
    }
    expect(orders.size).toBe(2);
  });

  it('an eliminated player’s units, shop and opening go back to the pool and are cleared', () => {
    const { s, db } = prepAt(3, 2, 7);
    const p = player(s, 0);
    p.hp = 1;
    give(s, 0, 'g2', 2, { zone: 'board', row: 0, col: 3 }, ['a']);
    give(s, 0, 'g1a', 1, { zone: 'bench', slot: 0 });
    give(s, 0, 'g3', 1, { zone: 'bench', slot: 5 });
    setShop(s, 0, ['g1c', 'g1d', null, 'g2b', null]);
    p.locked = true;
    takeCopies(s, 'g1e', 1);
    p.opening = ['g1e'];
    expect(poolInvariant(s, db)).toBe(true);
    const report = finishWith(s, db, (job) => (job.a === 0 ? result('side1', [], [surv()]) : result('side0')));
    expect(report.eliminated).toEqual([0]);
    expect(p).toMatchObject({ alive: false, hp: 0, placement: 3, opening: null, locked: false });
    expect(emptyBoard(p)).toBe(true);
    expect(p.shop).toEqual([null, null, null, null, null]);
    expect(p.board).toHaveLength(4);
    expect(p.bench).toHaveLength(9);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('the last seat standing gets placement 1 and the match ends', () => {
    const { s, db } = prepAt(3, 2, 7);
    player(s, 0).hp = 1;
    player(s, 2).hp = 2;
    const report = finishWith(s, db, (job) => (job.a === 1 ? result('side0') : result('side1', [], [surv(), surv()])));
    expect(report).toMatchObject({ eliminated: [0, 2], ended: true });
    expect(s.players.map((p) => p.placement)).toEqual([3, 1, 2]);
    expect([s.phase, s.pending]).toEqual(['ended', null]);
  });

  it('Review Focus 4: two players at hp 3 drawing at stage 4 are both out, with distinct placements', () => {
    const { s, db } = prepAt(2, 4, 1);
    for (const p of s.players) p.hp = 3;
    const report = runRound(s, db);
    expect(report.outcomes).toEqual([
      { seat: 0, result: 'draw', damage: 8 },
      { seat: 1, result: 'draw', damage: 8 },
    ]);
    expect(report).toMatchObject({ eliminated: [0, 1], ended: true });
    expect(s.phase).toBe('ended');
    expect(s.players.map((p) => p.placement).sort()).toEqual([1, 2]);
    for (const p of s.players) expect(p).toMatchObject({ alive: false, hp: 0 });
  });

  it('reaching 10-1 ends the match by hp, ties by the match rng', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const { s, db } = prepAt(4, 9, 7, seed);
      Object.assign(player(s, 3), { alive: false, placement: 4, hp: 0 });
      s.players.slice(0, 3).forEach((p, i) => (p.hp = [50, 80, 50][i]!));
      const report = finishWith(s, db, () => result('side0'));
      expect(report).toMatchObject({ stage: 9, round: 7, eliminated: [], ended: true });
      expect([s.phase, s.stage, s.round, s.pending]).toEqual(['ended', 10, 1, null]);
      expect(player(s, 1).placement).toBe(1);
      const tied = [player(s, 0).placement, player(s, 2).placement];
      expect([...tied].sort()).toEqual([2, 3]);
      orders.add(tied.join(','));
    }
    expect(orders.size).toBe(2);
  });
});

// ---------------------------------------------------------------- runRound and whole matches

describe('createMatch seed', () => {
  it('accepts an integer seed in 0..2^32-1 and throws on anything else (M9)', () => {
    const db = roundsDb();
    for (const ok of [0, 1, 4294967295]) expect(() => createMatch({ seats: 2, seed: ok }, db)).not.toThrow();
    for (const bad of [-1, 1.5, 4294967296, Number.NaN, Infinity]) {
      expect(() => createMatch({ seats: 2, seed: bad }, db)).toThrow(/seed/);
    }
  });
});

describe('runRound', () => {
  it('Review Focus 3: a player with zero units loses and takes stage damage', () => {
    const { s, db } = prepAt(2, 2, 1);
    give(s, 1, 'g1a', 1, { zone: 'board', row: 0, col: 3 });
    const report = runRound(s, db);
    expect(report.outcomes).toEqual([
      { seat: 0, result: 'loss', damage: 2 + 1 },
      { seat: 1, result: 'win', damage: 0 },
    ]);
    expect(player(s, 0).hp).toBe(97);
  });

  it('closes the opening first when called in the opening', () => {
    const db = roundsDb();
    const s = createMatch({ seats: 2, seed: 3 }, db);
    const report = runRound(s, db);
    expect([report.stage, report.round]).toEqual([1, 2]);
    expect([s.phase, s.stage, s.round]).toEqual(['prep', 1, 3]);
  });

  it('a 2-seat match reaches the end within the cap with placements {1, 2}', () => {
    const { s, reports } = playMatch(2, 11, roundsDb());
    // Ends by elimination (not by the 10-1 cap): seat 0 is out in 3-5, the 15th round, and seat 1 wins.
    expect([s.phase, s.stage, s.round, reports.length]).toEqual(['ended', 3, 5, 15]);
    expect(reports.at(-1)).toMatchObject({ stage: 3, round: 5, eliminated: [0], ended: true });
    expect(s.players.map((p) => [p.alive, p.hp, p.placement])).toEqual([
      [false, 0, 2],
      [true, 94, 1],
    ]);
  });

  it('poolInvariant holds after every round of a 4-seat match', () => {
    const db = roundsDb();
    let checks = 0;
    const { s } = playMatch(4, 21, db, (state) => {
      expect(poolInvariant(state, db)).toBe(true);
      checks += 1;
    });
    expect(checks).toBeGreaterThan(20);
    expect(s.players.map((p) => p.placement).sort()).toEqual([1, 2, 3, 4]);
  });

  it('the same seed gives byte-identical state and reports; another seed differs', () => {
    const db = roundsDb();
    const play = (seed: number): string => JSON.stringify(playMatch(3, seed, db));
    const a = play(8);
    expect(play(8)).toBe(a);
    expect(play(9)).not.toBe(a);
  });
});

// ---------------------------------------------------------------- phase guards

describe('phase guards', () => {
  it('each step throws outside its phase', () => {
    const db = roundsDb();
    const s = createMatch({ seats: 2, seed: 1 }, db);
    expect(() => startBattles(s, db)).toThrow();
    expect(() => finishBattles(s, [], db)).toThrow();
    closeOpening(s, db);
    expect(() => closeOpening(s, db)).toThrow();
    expect(() => finishBattles(s, [], db)).toThrow();
    const jobs = startBattles(s, db);
    expect(() => startBattles(s, db)).toThrow();
    expect(() => runRound(s, db)).toThrow();
    expect(() => finishBattles(s, [], db)).toThrow();
    expect(s.phase).toBe('battle');
    finishBattles(s, jobs.map(() => result('side0')), db);
    expect(s.phase).toBe('prep');
  });

  it('runRound throws once the match has ended', () => {
    const { s, db } = prepAt(2, 4, 1);
    for (const p of s.players) p.hp = 3;
    runRound(s, db);
    expect(() => runRound(s, db)).toThrow();
  });

  it('exports the round flow from the package index', () => {
    expect(typeof api.closeOpening).toBe('function');
    expect(typeof api.startBattles).toBe('function');
    expect(typeof api.finishBattles).toBe('function');
    expect(typeof api.runRound).toBe('function');
    expect(typeof api.pairPlayers).toBe('function');
  });
});
