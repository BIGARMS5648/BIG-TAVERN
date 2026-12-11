// A second, independent rendering of the bot match loop (R33 a, k) for tests: it can watch every
// seat's prep, and its summary is the reference runBotMatch must equal.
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
} from '@big-tavern/sim';
import type { ContentDb, MatchState } from '@big-tavern/sim';
import { pickOpening, planPrep } from '../src/index';
import type { MatchSummary } from '../src/index';

/**
 * Plays a match with every seat on the Normal bot. `onPrep(s, seat)` sees the live state just before
 * that seat plans (do not mutate it). Clock values are the brief's literals, not the engine constants.
 */
export function playReference(
  seed: number,
  seats: number,
  db: ContentDb,
  onPrep: (s: MatchState, seat: number) => void = () => {},
): MatchSummary {
  const s = createMatch({ seats, seed }, db);
  const rngs = s.players.map((p) => createRng(deriveSeed(seed, 0xb07, p.seat)));
  const rngOf = (seat: number) => rngs[seat]!;
  for (const p of s.players) {
    applyIntent(s, p.seat, { kind: 'pickOpening', index: pickOpening(s, p.seat, db, rngOf(p.seat)) }, db);
  }
  closeOpening(s, db);

  let clock = 15 + 3;
  let rounds = 0;
  const finalTraits: Record<string, number>[] = s.players.map(() => ({}));
  const lastBoards: string[][] = s.players.map(() => []);
  while (s.phase !== 'ended') {
    const prepSeconds = s.stage === 1 ? 20 : 30;
    for (const p of s.players) {
      if (!p.alive) continue;
      onPrep(s, p.seat);
      for (const intent of planPrep(s, p.seat, db, rngOf(p.seat))) applyIntent(s, p.seat, intent, db);
    }
    const jobs = startBattles(s, db);
    for (const job of jobs) {
      const real = typeof job.b === 'number' ? [job.a, job.b] : [job.a];
      for (const seat of real) {
        lastBoards[seat] = s.players[seat]!.board.flat().flatMap((u) => (u === null ? [] : [u.unitId]));
      }
    }
    const results = jobs.map((job) => simulateBattle(job.input, db));
    const longest = Math.max(...results.map((r) => r.ticks));
    jobs.forEach((job, i) => {
      const r = results[i]!;
      finalTraits[job.a] = { ...r.activeTraits[0] };
      if (typeof job.b === 'number') finalTraits[job.b] = { ...r.activeTraits[1] };
    });
    clock += prepSeconds + Math.floor(longest / 20) + 3;
    rounds += 1;
    finishBattles(s, results, db);
  }

  const winner = s.players.find((p) => p.placement === 1)!;
  return {
    placements: s.players.map((p) => p.placement!),
    rounds,
    gameClockSeconds: clock,
    finalTraits,
    winnerUnits: lastBoards[winner.seat]!,
    finalHash: hashJson(s),
  };
}
