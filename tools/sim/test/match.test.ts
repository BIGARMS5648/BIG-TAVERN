import { describe, expect, it } from 'vitest';
import type { PlayerId } from '@big-tavern/engine';
import type { AiLevel } from '@big-tavern/ai';
import { STARTER_DECKS } from '@big-tavern/cards';
import { playMatch } from '../src/match';
import type { DeckSpec, MatchRecord } from '../src/match';
import { summarize } from '../src/run';
import { fuzzGame } from '../src/fuzz';

const machine: DeckSpec = STARTER_DECKS['machine-starter'];
const tavern: DeckSpec = STARTER_DECKS['tavern-starter'];

describe('playMatch', () => {
  it('is deterministic per seed and always finishes', () => {
    const o = { seed: 5, decks: [STARTER_DECKS['machine-starter'], STARTER_DECKS['tavern-starter']] as [DeckSpec, DeckSpec], ai: ['normal', 'normal'] as [AiLevel, AiLevel], first: 0 as const };
    expect(playMatch(o)).toEqual(playMatch(o)); expect(playMatch(o).turns).toBeLessThanOrEqual(60);
  });

  it('normal beats easy in at least 75% of 200 games', () => {
    let wins = 0;
    for (let i = 0; i < 200; i++) { const r = playMatch({ seed: i, decks: [machine, tavern], ai: ['normal', 'easy'], first: (i % 2) as PlayerId }); if (r.winner === 0) wins++; }
    expect(wins / 200).toBeGreaterThanOrEqual(0.75);
  }, 120_000);

  it('calls a game still running when turn maxTurns ends a draw', () => {
    const r = playMatch({ seed: 3, decks: [machine, tavern], ai: ['normal', 'normal'], first: 1, maxTurns: 4 });
    expect(r).toEqual({ winner: 'draw', turns: 4, first: 1 });
  });
});

describe('summarize', () => {
  const game = (winner: MatchRecord['winner'], first: PlayerId, turns: number, drawn: MatchRecord['drawn'], played: MatchRecord['played']) =>
    ({ winner, first, turns, drawn, played });

  it('turns match records into the win-rate report (deck a sits in seat 0)', () => {
    const report = summarize([
      game(0, 0, 10, [['x', 'y'], ['z']], [['x'], ['z']]),
      game(1, 1, 20, [['x', 'w'], ['z']], [[], ['z']]),
      game('draw', 0, 60, [['y'], []], [['y'], []]),
      game(0, 1, 14, [['x'], ['z']], [['x'], []]),
    ]);
    expect(report).toEqual({
      games: 4,
      winRate: { a: 0.5, b: 0.25, draw: 0.25 },
      firstPlayerWinRate: 0.5,
      avgTurns: 26,
      perCard: {
        w: { drawnWinRate: 0, playedWinRate: null, games: 1 },
        x: { drawnWinRate: 0.6667, playedWinRate: 1, games: 3 },
        y: { drawnWinRate: 0.5, playedWinRate: 0, games: 2 },
        z: { drawnWinRate: 0.3333, playedWinRate: 0.5, games: 3 },
      },
    });
  });
});

describe('fuzzGame', () => {
  it('plays random legal actions over the real card db without breaking an invariant', () => {
    for (let seed = 1; seed <= 30; seed++) expect(fuzzGame(seed), `seed ${seed}`).toBeNull();
  });
});
