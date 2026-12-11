// Headless matches with every seat on the Normal bot, battles simulated in place, and a game clock
// that estimates how long the match would take a human table.
import {
  applyIntent,
  closeOpening,
  createMatch,
  createRng,
  deriveSeed,
  finishBattles,
  hashJson,
  simulateBattle,
  startBattles,
  TICKS_PER_SECOND,
} from '@big-tavern/sim';
import type { ContentDb, Rng } from '@big-tavern/sim';
import { pickOpening, planPrep } from './bot';

export type MatchSummary = {
  /** By seat. */
  placements: number[];
  /** Battle rounds played. */
  rounds: number;
  gameClockSeconds: number;
  /** Per seat: the trait levels of its own side in its last real battle (a ghost copy's don't count); {} if none. */
  finalTraits: Record<string, number>[];
  /**
   * Unit ids on placement 1's board in row-major order, as it stood in that seat's last real battle (R34): the
   * match-end board can be empty when the last seats fall together.
   */
  winnerUnits: string[];
  /** hashJson of the final MatchState (R36). */
  finalHash: string;
};

/** Tag for the per-seat bot rng streams: createRng(deriveSeed(seed, BOT_RNG_TAG, seat)). */
const BOT_RNG_TAG = 0xb07;
const OPENING_SECONDS = 15;
const STAGE1_PREP_SECONDS = 20;
const PREP_SECONDS = 30;
/** Added to every round (the opening included) for transitions. */
const ROUND_OVERHEAD_SECONDS = 3;

/**
 * Plays a whole match: createMatch, each seat's opening pick, closeOpening, then per round every alive
 * seat (ascending) plans and applies its prep (failures ignored), startBattles, simulateBattle per job
 * and finishBattles, until the match ends. The bots draw only from their own per-seat rngs.
 * Clock: the opening counts 15 + 3 s; each round its prep (20 s in stage 1, else 30 s) + the longest
 * battle's whole seconds + 3 s.
 */
export function runBotMatch(opts: { seed: number; seats: number; db: ContentDb }): MatchSummary {
  const { seed, seats, db } = opts;
  const s = createMatch({ seats, seed }, db);
  const rngs = s.players.map((p) => createRng(deriveSeed(seed, BOT_RNG_TAG, p.seat)));
  const rngOf = (seat: number): Rng => {
    const rng = rngs[seat];
    if (rng === undefined) throw new Error(`no bot rng for seat ${seat}`);
    return rng;
  };

  for (const p of s.players) {
    applyIntent(s, p.seat, { kind: 'pickOpening', index: pickOpening(s, p.seat, db, rngOf(p.seat)) }, db);
  }
  closeOpening(s, db);

  let clock = OPENING_SECONDS + ROUND_OVERHEAD_SECONDS;
  let rounds = 0;
  const finalTraits: Record<string, number>[] = s.players.map(() => ({}));
  /** Per seat: the unit ids on its board in row-major order at its last real battle (R34). */
  const lastBoards: string[][] = s.players.map(() => []);
  while (s.phase !== 'ended') {
    const prepSeconds = s.stage === 1 ? STAGE1_PREP_SECONDS : PREP_SECONDS;
    for (const p of s.players) {
      if (!p.alive) continue;
      for (const intent of planPrep(s, p.seat, db, rngOf(p.seat))) applyIntent(s, p.seat, intent, db);
    }
    const jobs = startBattles(s, db);
    // A ghost battle is not its owner's battle: only seats on the real side of a job are recorded.
    for (const job of jobs) {
      for (const seat of typeof job.b === 'number' ? [job.a, job.b] : [job.a]) {
        const p = s.players[seat];
        if (p !== undefined) lastBoards[seat] = p.board.flat().flatMap((u) => (u === null ? [] : [u.unitId]));
      }
    }
    const results = jobs.map((job) => simulateBattle(job.input, db));
    let longest = 0;
    jobs.forEach((job, i) => {
      const r = results[i];
      if (r === undefined) throw new Error(`no result for battle ${job.id}`);
      longest = Math.max(longest, r.ticks);
      finalTraits[job.a] = { ...r.activeTraits[0] };
      if (typeof job.b === 'number') finalTraits[job.b] = { ...r.activeTraits[1] };
    });
    clock += prepSeconds + Math.floor(longest / TICKS_PER_SECOND) + ROUND_OVERHEAD_SECONDS;
    rounds += 1;
    finishBattles(s, results, db);
  }

  const placements = s.players.map((p) => {
    if (p.placement === null) throw new Error(`seat ${p.seat} has no placement`);
    return p.placement;
  });
  const winner = s.players.find((p) => p.placement === 1);
  const winnerUnits = winner === undefined ? [] : (lastBoards[winner.seat] ?? []);
  return { placements, rounds, gameClockSeconds: clock, finalTraits, winnerUnits, finalHash: hashJson(s) };
}
