import { describe, expect, it } from 'vitest';
import { testContent } from '@big-tavern/content/testing';
import { planPrep, runBotMatch } from '@big-tavern/ai';
import {
  applyIntent,
  closeOpening,
  countBoard,
  createMatch,
  createRng,
  deriveSeed,
  FILL_COLS,
  finishBattles,
  MAX_ITEMS_PER_UNIT,
  MAX_LEVEL,
  poolInvariant,
  runRound,
  simulateBattle,
  startBattles,
} from '@big-tavern/sim';
import type { BattleInput, Intent, Loc, MatchState, PlacedUnit, PlayerState, Rng, UnitInstance } from '@big-tavern/sim';

const db = testContent();
const BASE_SEED = 0xf022;
const SAFETY_STAGE = 10;
const TEAM_SIZE = 9;

// ---------------------------------------------------------------- fuzz helpers

function int(rng: Rng, lo: number, hi: number): number {
  return lo + rng.int(hi - lo + 1);
}

function randomLoc(rng: Rng): Loc {
  return rng.chance(5000)
    ? { zone: 'board', row: int(rng, -1, 4), col: int(rng, -1, 7) }
    : { zone: 'bench', slot: int(rng, -1, 9) };
}

function randomIntent(rng: Rng, p: PlayerState): Intent {
  switch (int(rng, 0, 7)) {
    case 0:
      return { kind: 'buy', slot: int(rng, -1, 6) };
    case 1:
      return { kind: 'sell', from: randomLoc(rng) };
    case 2:
      return { kind: 'move', from: randomLoc(rng), to: randomLoc(rng) };
    case 3:
      return { kind: 'refresh' };
    case 4:
      return { kind: 'buyXp' };
    case 5:
      return { kind: 'lock', locked: rng.chance(5000) };
    case 6:
      return { kind: 'equip', item: int(rng, -1, p.items.length + 1), to: randomLoc(rng) };
    default:
      return { kind: 'pickOpening', index: int(rng, -1, 3) };
  }
}

function allIntegers(v: unknown, path: string): string | null {
  if (typeof v === 'number') return Number.isInteger(v) ? null : `${path} = ${v}`;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const bad = allIntegers(v[i], `${path}[${i}]`);
      if (bad !== null) return bad;
    }
  } else if (typeof v === 'object' && v !== null) {
    for (const [k, x] of Object.entries(v)) {
      const bad = allIntegers(x, `${path}.${k}`);
      if (bad !== null) return bad;
    }
  }
  return null;
}

function checkInvariants(s: MatchState, where: string): void {
  const fail = (what: string): never => {
    throw new Error(`${where}: ${what}`);
  };
  if (!poolInvariant(s, db)) fail('pool invariant');
  for (const p of s.players) {
    if (p.gold < 0) fail(`seat ${p.seat} gold ${p.gold}`);
    if (p.level <= 0 || p.level > MAX_LEVEL) fail(`seat ${p.seat} level ${p.level}`);
    if (countBoard(p) > p.level) fail(`seat ${p.seat} board count ${countBoard(p)} > level ${p.level}`);
    for (const u of [...p.board.flat(), ...p.bench]) {
      if (u !== null && u.items.length > MAX_ITEMS_PER_UNIT) fail(`seat ${p.seat} unit ${u.iid} has ${u.items.length} items`);
    }
  }
  const bad = allIntegers(s, 'state');
  if (bad !== null) fail(`non-integer ${bad}`);
  expect(JSON.parse(JSON.stringify(s)) as MatchState, `${where}: JSON round trip`).toStrictEqual(s);
}

describe('fuzz', () => {
  it('keeps every invariant over 30 random matches of 4-8 seats', () => {
    for (let m = 0; m < 30; m++) {
      const rng = createRng(deriveSeed(BASE_SEED, m));
      const seats = 4 + (m % 5);
      const s = createMatch({ seats, seed: m + 1 }, db);
      checkInvariants(s, `match ${m} start`);
      let round = 0;
      while (s.phase !== 'ended' && s.stage < SAFETY_STAGE) {
        for (const p of s.players) {
          const n = int(rng, 0, 12);
          for (let i = 0; i < n; i++) {
            applyIntent(s, p.seat, randomIntent(rng, p), db);
            checkInvariants(s, `match ${m} round ${round} seat ${p.seat} intent ${i}`);
          }
        }
        runRound(s, db);
        round += 1;
        checkInvariants(s, `match ${m} after round ${round}`);
      }
      expect(s.phase, `match ${m} ends`).toBe('ended');
      expect(s.stage, `match ${m} ends before the cap`).toBeLessThan(SAFETY_STAGE);
    }
  }, 120_000);
});

// ---------------------------------------------------------------- golden

describe('golden determinism', () => {
  it('replays a seed-7 8-seat bot match identically', () => {
    const summary = runBotMatch({ seed: 7, seats: 8, db });
    const again = runBotMatch({ seed: 7, seats: 8, db });
    expect(again).toStrictEqual(summary);
    expect({
      placements: summary.placements,
      rounds: summary.rounds,
      finalHash: summary.finalHash,
    }).toMatchSnapshot();
  });
});

// ---------------------------------------------------------------- performance

/** Tops a side up to 9 units: the seat's bench (slot order), then 1-star guests in db order. */
function topUp(units: PlacedUnit[], bench: (UnitInstance | null)[], nextIid: { n: number }): PlacedUnit[] {
  const out = units.map((u) => ({ ...u }));
  const taken = new Set(out.map((u) => `${u.local.row},${u.local.col}`));
  const free: { row: number; col: number }[] = [];
  for (let row = 0; row < 4; row++) for (const col of FILL_COLS) if (!taken.has(`${row},${col}`)) free.push({ row, col });
  const extras: { unitId: string; star: 1 | 2 | 3; items: string[]; iid: number }[] = [];
  for (const u of bench) if (u !== null) extras.push({ unitId: u.unitId, star: u.star, items: [...u.items], iid: u.iid });
  const guests = db.guestsByCost.flat();
  for (let g = 0; extras.length + out.length < TEAM_SIZE; g++) {
    const id = guests[g % guests.length];
    if (id === undefined) throw new Error('no guests in content');
    extras.push({ unitId: id, star: 1, items: [], iid: nextIid.n++ });
  }
  for (const e of extras) {
    if (out.length >= TEAM_SIZE) break;
    const local = free.shift();
    if (local === undefined) break;
    out.push({ iid: e.iid, unitId: e.unitId, star: e.star, items: e.items, local });
  }
  return out;
}

function gatherInputs(want: number): BattleInput[] {
  const found: { input: BattleInput; size: number }[] = [];
  const nextIid = { n: 1_000_000 };
  for (let seed = 1; found.length < want; seed++) {
    const s = createMatch({ seats: 8, seed }, db);
    const rngs = s.players.map((p) => createRng(deriveSeed(seed, 0xb07, p.seat)));
    for (const p of s.players) {
      const rng = rngs[p.seat];
      if (rng === undefined) throw new Error('no rng');
      applyIntent(s, p.seat, { kind: 'pickOpening', index: int(rng, 0, 2) }, db);
    }
    closeOpening(s, db);
    while (s.phase !== 'ended') {
      for (const p of s.players) {
        const rng = rngs[p.seat];
        if (!p.alive || rng === undefined) continue;
        for (const intent of planPrep(s, p.seat, db, rng)) applyIntent(s, p.seat, intent, db);
      }
      const jobs = startBattles(s, db);
      for (const job of jobs) {
        if (job.b === 'creeps') continue;
        const ownerB = typeof job.b === 'number' ? job.b : job.b.ghostOf;
        const benchOf = (seat: number): (UnitInstance | null)[] => s.players[seat]?.bench ?? [];
        const sides = [
          topUp(job.input.sides[0].units, benchOf(job.a), nextIid),
          topUp(job.input.sides[1].units, benchOf(ownerB), nextIid),
        ];
        const input: BattleInput = {
          ...job.input,
          sides: [
            { ...job.input.sides[0], units: sides[0] ?? [] },
            { ...job.input.sides[1], units: sides[1] ?? [] },
          ],
        };
        found.push({ input, size: sides.reduce((a, x) => a + (x?.length ?? 0), 0) });
      }
      finishBattles(s, jobs.map((job) => simulateBattle(job.input, db)), db);
    }
  }
  // Prefer the largest boards; the sort is stable so equal sizes keep match order.
  return found
    .map((f, i) => ({ ...f, i }))
    .sort((a, b) => b.size - a.size || a.i - b.i)
    .slice(0, want)
    .map((f) => {
      for (const side of f.input.sides) expect(side.units, 'every collected side has a full team').toHaveLength(TEAM_SIZE);
      return f.input;
    });
}

describe('performance', () => {
  it('simulates 200 9v9 battles in under 6 seconds', () => {
    const inputs = gatherInputs(200);
    expect(inputs).toHaveLength(200);
    const t0 = performance.now();
    for (const input of inputs) simulateBattle(input, db);
    const ms = performance.now() - t0;
    console.log(`simulateBattle 9v9: ${(ms / 200).toFixed(2)} ms average over 200 battles (${ms.toFixed(0)} ms total)`);
    expect(ms).toBeLessThan(6000);
  });
});
