import { Worker } from 'node:worker_threads';

/** Helpers shared by the `pnpm sim` and `pnpm fuzz` command lines. */

/** The part of a worker's job these helpers read: its games `from`..`to`-1. */
export interface Slice { from: number; to: number }

/**
 * Runs `script` (the calling module's `import.meta.url`) in a worker thread with `job` as its workerData,
 * and resolves with the one message the worker posts back.
 */
export function inWorker<R>(script: string, job: Slice): Promise<R> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(script), { workerData: job });
    w.once('message', resolve);
    w.once('error', reject);
    w.once('exit', (code) => { if (code !== 0) reject(new Error(`worker for games ${job.from}..${job.to - 1} exited with code ${code}`)); });
  });
}

/** The value of `--flag` as a whole number of at least `min`; anything else is an error naming the flag. */
export function wholeNumber(value: string | undefined, flag: string, min: number): number {
  const n = Number(value);
  if (value === undefined || !Number.isInteger(n) || n < min) throw new Error(`--${flag} needs a whole number of at least ${min}`);
  return n;
}
