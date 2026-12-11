// PvP pairing and the recent-opponent memory it reads.
import type { Rng } from '../core/rng';
import { PAIRING_ATTEMPTS, RECENT_OPPONENTS_WINDOW } from '../rules';
import type { Pairing, PlayerState } from './types';

function met(recent: Record<number, number[]>, x: number, y: number): boolean {
  return (recent[x] ?? []).includes(y) || (recent[y] ?? []).includes(x);
}

/**
 * Pairs the alive seats for a PvP round. Works on `alive` sorted ascending: each of up to
 * PAIRING_ATTEMPTS attempts shuffles a copy and pairs neighbours (0,1), (2,3), ...; a pair repeats when
 * either seat lists the other in `recent`. The first attempt with no repeat wins, else the first with
 * the fewest. With an odd count the last seat of that attempt is left over and fights a ghost of a seat
 * picked uniformly from the other alive seats; its pairing comes last.
 */
export function pairPlayers(alive: number[], recent: Record<number, number[]>, rng: Rng): Pairing[] {
  if (alive.length < 2) throw new Error(`pairPlayers needs 2 or more seats, got ${alive.length}`);
  const sorted = [...alive].sort((x, y) => x - y);
  let best: number[] = sorted;
  let bestRepeats = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < PAIRING_ATTEMPTS && bestRepeats > 0; attempt++) {
    const order = [...sorted];
    rng.shuffle(order);
    let repeats = 0;
    for (let i = 0; i + 1 < order.length; i += 2) if (met(recent, order[i] as number, order[i + 1] as number)) repeats += 1;
    if (repeats < bestRepeats) {
      best = order;
      bestRepeats = repeats;
    }
  }
  const pairs: Pairing[] = [];
  for (let i = 0; i + 1 < best.length; i += 2) pairs.push({ a: best[i] as number, b: best[i + 1] as number });
  if (best.length % 2 === 1) {
    const leftover = best[best.length - 1] as number;
    pairs.push({ a: leftover, b: { ghostOf: rng.pick(sorted.filter((seat) => seat !== leftover)) } });
  }
  return pairs;
}

/** Remembers a PvP opponent (a ghost's owner for the ghost battle), keeping the last RECENT_OPPONENTS_WINDOW. */
export function rememberOpponent(p: PlayerState, seat: number): void {
  p.recentOpponents = [...p.recentOpponents, seat].slice(-RECENT_OPPONENTS_WINDOW);
}
