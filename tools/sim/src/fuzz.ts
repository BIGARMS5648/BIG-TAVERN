import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createGame, randInt } from '@big-tavern/engine';
import type { GameState, PlayerId } from '@big-tavern/engine';
import { playRandomGame } from '@big-tavern/engine/random-game';
import { DB } from '@big-tavern/cards';

/** Every card a deck could hold: no tokens, no system placeholders. Mixed theme groups on purpose, for more interactions. */
const POOL: string[] = DB.cards().filter((c) => !c.token && !c.id.startsWith('sys-')).map((c) => c.id);
const HEROES: string[] = DB.heroes().map((h) => h.id);

/** A new game from `seed`: random heroes, 30 random cards each from the whole pool, a random first player. */
export function fuzzStart(seed: number): GameState {
  let rng = seed >>> 0;
  const pick = <T>(xs: readonly T[]): T => {
    const [i, next] = randInt(rng, xs.length);
    rng = next;
    return xs[i] as T;
  };
  const deck = (): string[] => Array.from({ length: 30 }, () => pick(POOL));
  const heroes: [string, string] = [pick(HEROES), pick(HEROES)];
  const decks: [string[], string[]] = [deck(), deck()];
  const first = pick([0, 1] as const) as PlayerId;
  return createGame({ seed, decks, heroes, first }, DB);
}

/**
 * One random-legal-action game over the real card db from `fuzzStart(seed)`, mulligans included, with the
 * engine's rule invariants checked after every action. Null when the game ended cleanly, else what broke.
 */
export function fuzzGame(seed: number): string | null {
  try {
    playRandomGame(fuzzStart(seed), seed, DB);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

interface Violation { seed: number; problem: string }
/** Games `seed + from` .. `seed + to - 1`. */
interface Job { role: 'fuzz'; seed: number; from: number; to: number }

function runGames(job: Job): Violation[] {
  const out: Violation[] = [];
  for (let i = job.from; i < job.to; i++) {
    const problem = fuzzGame(job.seed + i);
    if (problem !== null) out.push({ seed: job.seed + i, problem });
  }
  return out;
}

function inWorker(job: Job): Promise<Violation[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: job });
    w.once('message', resolve);
    w.once('error', reject);
    w.once('exit', (code) => { if (code !== 0) reject(new Error(`worker for games ${job.from}..${job.to - 1} exited with code ${code}`)); });
  });
}

function wholeNumber(value: string | undefined, flag: string, min: number): number {
  const n = Number(value);
  if (value === undefined || !Number.isInteger(n) || n < min) throw new Error(`--${flag} needs a whole number of at least ${min}`);
  return n;
}

/** Shown violations; the count covers all of them. */
const SHOWN = 20;

/** `pnpm fuzz --n <games> --seed <n> [--workers 4]`: exit code 1 on any violation. */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { n: { type: 'string' }, seed: { type: 'string' }, workers: { type: 'string', default: '1' } } });
  const n = wholeNumber(values.n, 'n', 1);
  const seed = wholeNumber(values.seed, 'seed', 0);
  const workers = Math.min(n, wholeNumber(values.workers, 'workers', 1));
  const started = performance.now();
  const jobs: Job[] = Array.from({ length: workers }, (_, w) =>
    ({ role: 'fuzz', seed, from: Math.floor((n * w) / workers), to: Math.floor((n * (w + 1)) / workers) }));
  const violations = workers === 1 ? runGames(jobs[0]!) : (await Promise.all(jobs.map(inWorker))).flat();
  for (const v of violations.slice(0, SHOWN)) console.log(v.problem);
  if (violations.length > SHOWN) console.log(`... and ${violations.length - SHOWN} more`);
  console.log(`${n} games from seed ${seed}: ${violations.length} violations (${((performance.now() - started) / 1000).toFixed(1)} s on ${workers} worker(s))`);
  if (violations.length > 0) process.exitCode = 1;
}

const isJob = (x: unknown): x is Job => typeof x === 'object' && x !== null && (x as { role?: unknown }).role === 'fuzz';
const isEntry = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (!isMainThread && isJob(workerData)) {
  parentPort?.postMessage(runGames(workerData));
} else if (isEntry) {
  main().catch((e: unknown) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  });
}
