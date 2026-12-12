import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { validateDeck } from '@big-tavern/engine';
import type { PlayerId } from '@big-tavern/engine';
import type { AiLevel } from '@big-tavern/ai';
import { DB, STARTER_DECKS } from '@big-tavern/cards';
import { recordMatch } from './match';
import type { DeckSpec, MatchRecord } from './match';

/**
 * Per card, over the games where its deck's seat drew it (kept it in the opening hand or drew it later):
 * the share of those games that seat won, the same over the games it played the card (null when it never
 * did), and how many games drew it. A copy in each deck counts once per seat.
 */
export interface CardStats { drawnWinRate: number; playedWinRate: number | null; games: number }
/** Rates are shares of all games (0–1); a draw is no win for anyone. Deck a sits in seat 0. */
export interface SimReport {
  games: number;
  winRate: { a: number; b: number; draw: number };
  firstPlayerWinRate: number;
  avgTurns: number;
  perCard: Record<string, CardStats>;
}

type Tally = Pick<MatchRecord, 'winner' | 'turns' | 'first' | 'drawn' | 'played'>;

const round = (x: number): number => Math.round(x * 10_000) / 10_000;

export function summarize(records: readonly Tally[]): SimReport {
  const n = records.length;
  const share = (f: (r: Tally) => boolean): number => round(records.filter(f).length / n);
  const counts = new Map<string, { drawn: number; drawnWins: number; played: number; playedWins: number }>();
  const of = (id: string) => {
    let c = counts.get(id);
    if (!c) counts.set(id, (c = { drawn: 0, drawnWins: 0, played: 0, playedWins: 0 }));
    return c;
  };
  for (const r of records) {
    for (const p of [0, 1] as const) {
      const won = r.winner === p ? 1 : 0;
      for (const id of r.drawn[p]) { const c = of(id); c.drawn += 1; c.drawnWins += won; }
      for (const id of r.played[p]) { const c = of(id); c.played += 1; c.playedWins += won; }
    }
  }
  const perCard: Record<string, CardStats> = {};
  for (const id of [...counts.keys()].sort()) {
    const c = counts.get(id)!;
    perCard[id] = {
      drawnWinRate: round(c.drawnWins / c.drawn),
      playedWinRate: c.played === 0 ? null : round(c.playedWins / c.played),
      games: c.drawn,
    };
  }
  return {
    games: n,
    winRate: { a: share((r) => r.winner === 0), b: share((r) => r.winner === 1), draw: share((r) => r.winner === 'draw') },
    firstPlayerWinRate: share((r) => r.winner === r.first),
    avgTurns: round(records.reduce((t, r) => t + r.turns, 0) / n),
    perCard,
  };
}

/** Games `from`..`to`-1 of a run: game i uses seed `seed + i`, and the first player alternates (deck a starts the even games). */
interface Job { role: 'sim'; a: DeckSpec; b: DeckSpec; ai: AiLevel; seed: number; from: number; to: number }

function playGames(job: Job): MatchRecord[] {
  const out: MatchRecord[] = [];
  for (let i = job.from; i < job.to; i++) {
    out.push(recordMatch({ seed: job.seed + i, decks: [job.a, job.b], ai: [job.ai, job.ai], first: (i % 2) as PlayerId }));
  }
  return out;
}

function inWorker(job: Job): Promise<MatchRecord[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: job });
    w.once('message', resolve);
    w.once('error', reject);
    w.once('exit', (code) => { if (code !== 0) reject(new Error(`worker for games ${job.from}..${job.to - 1} exited with code ${code}`)); });
  });
}

function deckNamed(name: string | undefined): DeckSpec {
  const deck = STARTER_DECKS[name as keyof typeof STARTER_DECKS] as DeckSpec | undefined;
  if (!deck) throw new Error(`unknown deck ${String(name)}; known: ${Object.keys(STARTER_DECKS).join(', ')}`);
  const problems = validateDeck(deck.cards, deck.hero, DB);
  if (problems.length > 0) throw new Error(`deck ${name} is not legal: ${JSON.stringify(problems)}`);
  return deck;
}

function wholeNumber(value: string | undefined, flag: string, min: number): number {
  const n = Number(value);
  if (value === undefined || !Number.isInteger(n) || n < min) throw new Error(`--${flag} needs a whole number of at least ${min}`);
  return n;
}

/** `pnpm sim --a <deck> --b <deck> --n <games> --seed <n> [--ai normal] [--workers 4] [--out file]` */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      a: { type: 'string' }, b: { type: 'string' }, n: { type: 'string' }, seed: { type: 'string' },
      ai: { type: 'string', default: 'normal' }, workers: { type: 'string', default: '1' }, out: { type: 'string' },
    },
  });
  const [a, b] = [deckNamed(values.a), deckNamed(values.b)];
  const n = wholeNumber(values.n, 'n', 1);
  const seed = wholeNumber(values.seed, 'seed', 0);
  const workers = Math.min(n, wholeNumber(values.workers, 'workers', 1));
  if (values.ai !== 'easy' && values.ai !== 'normal') throw new Error(`--ai is easy or normal, not ${values.ai}`);
  const ai: AiLevel = values.ai;

  const started = performance.now();
  const jobs: Job[] = Array.from({ length: workers }, (_, w) =>
    ({ role: 'sim', a, b, ai, seed, from: Math.floor((n * w) / workers), to: Math.floor((n * (w + 1)) / workers) }));
  const records = workers === 1 ? playGames(jobs[0]!) : (await Promise.all(jobs.map(inWorker))).flat();
  const json = JSON.stringify(summarize(records), null, 2);
  console.log(json);
  if (values.out) {
    mkdirSync(dirname(values.out), { recursive: true });
    writeFileSync(values.out, `${json}\n`);
  }
  // Timing goes to stderr and never into the report, which stays the same for the same arguments.
  const thinking = records.flatMap((r) => r.thinking);
  const decisions = thinking.reduce((t, x) => t + x.decisions, 0);
  const mean = thinking.reduce((t, x) => t + x.totalMs, 0) / decisions;
  const max = Math.max(...thinking.map((x) => x.maxMs));
  console.error(`${n} games in ${((performance.now() - started) / 1000).toFixed(1)} s on ${workers} worker(s); `
    + `${ai} AI: ${decisions} decisions, mean ${mean.toFixed(3)} ms, max ${max.toFixed(1)} ms`);
}

const isJob = (x: unknown): x is Job => typeof x === 'object' && x !== null && (x as { role?: unknown }).role === 'sim';
const isEntry = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (!isMainThread && isJob(workerData)) {
  parentPort?.postMessage(playGames(workerData));
} else if (isEntry) {
  main().catch((e: unknown) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  });
}
