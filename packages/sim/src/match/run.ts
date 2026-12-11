// One whole round on a single machine: battles simulated in place.
import { simulateBattle } from '../battle/sim';
import type { ContentDb } from '../content/types';
import { closeOpening, finishBattles, startBattles } from './rounds';
import type { MatchState, RoundReport } from './types';

/**
 * Plays one round: in the opening it first closes it; then (prep only) startBattles, simulateBattle for
 * every job (not recorded), and finishBattles. Throws in 'battle' and 'ended'.
 */
export function runRound(s: MatchState, db: ContentDb): RoundReport {
  if (s.phase === 'opening') closeOpening(s, db);
  if (s.phase !== 'prep') throw new Error(`runRound in phase ${s.phase}`);
  const jobs = startBattles(s, db);
  return finishBattles(
    s,
    jobs.map((job) => simulateBattle(job.input, db)),
    db,
  );
}
