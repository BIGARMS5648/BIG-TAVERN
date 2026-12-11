import { describe, expect, it } from 'vitest';
import { testContent } from '@big-tavern/content/testing';
import { runBotMatch } from '../src/index';
import type { MatchSummary } from '../src/index';
import { playReference } from './loop';

const db = testContent();

// The 20 eight-seat matches are shared by the placement and game-clock tests.
let twenty: MatchSummary[] | null = null;
function twentyMatches(): MatchSummary[] {
  twenty ??= Array.from({ length: 20 }, (_, i) => runBotMatch({ seed: i + 1, seats: 8, db }));
  return twenty;
}

function median(xs: readonly number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

describe('runBotMatch', () => {
  it('gives the same MatchSummary for the same seed', () => {
    const a = runBotMatch({ seed: 7, seats: 8, db });
    const b = runBotMatch({ seed: 7, seats: 8, db });
    expect(b).toEqual(a);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  }, 60_000);

  it('matches an independent run of the loop and the game clock (R33 a, k)', () => {
    for (const [seed, seats] of [
      [3, 4],
      [11, 2],
    ] as const) {
      const summary = runBotMatch({ seed, seats, db });
      expect(summary).toEqual(playReference(seed, seats, db));
      expect(summary.finalTraits).toHaveLength(seats);
      expect(summary.winnerUnits.length).toBeGreaterThan(0);
      // the opening (15 + 3) plus at least the three stage-1 rounds (20 + 3 each)
      expect(summary.rounds).toBeGreaterThanOrEqual(3);
      expect(summary.gameClockSeconds).toBeGreaterThanOrEqual(18 + 3 * 23 + (summary.rounds - 3) * 33);
    }
  }, 60_000);

  it('ends 20 matches (seeds 1..20, 8 seats) with placements a permutation of 1..8', () => {
    const all = twentyMatches();
    expect(all).toHaveLength(20);
    for (const m of all) {
      expect([...m.placements].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(m.finalTraits).toHaveLength(8);
    }
    // different seeds play different matches
    expect(new Set(all.map((m) => JSON.stringify(m))).size).toBe(20);
  }, 300_000);

  it('reports winnerUnits from the last real battle of the winner and a hash of the final state (R34, R36)', () => {
    // The match-end board can differ from the last battle's board only when the last seats fall together (the
    // pool release clears the winner's board); the 20 matches never do, so there the two agree and the snapshot
    // is the independent reference's. Either way the winner's units are never lost.
    for (const m of twentyMatches()) {
      expect(m.winnerUnits.length).toBeGreaterThan(0);
      expect(m.finalHash).toMatch(/^[0-9a-f]{8}$/);
    }
    expect(new Set(twentyMatches().map((m) => m.finalHash)).size).toBe(20);
    expect(twentyMatches()[6]).toEqual(playReference(7, 8, db));
  }, 300_000);

  it('has a median game clock between 900 and 2400 seconds over those 20 matches', () => {
    const clock = median(twentyMatches().map((m) => m.gameClockSeconds));
    expect(clock).toBeGreaterThanOrEqual(900);
    expect(clock).toBeLessThanOrEqual(2400);
  }, 300_000);
});
