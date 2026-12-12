/** Seeded PRNG (mulberry32). State is a uint32 number; every call returns the next state. */

export function nextU32(s: number): [value: number, next: number] {
  const next = (s + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = (t ^ (t >>> 14)) >>> 0;
  return [value, next];
}

/** Integer in [0, n). */
export function randInt(s: number, n: number): [value: number, next: number] {
  const [v, next] = nextU32(s);
  return [Math.floor((v / 2 ** 32) * n), next];
}

/** Fisher–Yates on a copy; the input is not modified. */
export function shuffle<T>(items: readonly T[], s: number): [T[], number] {
  const out = [...items];
  let state = s;
  for (let i = out.length - 1; i > 0; i--) {
    const [j, next] = randInt(state, i + 1);
    state = next;
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return [out, state];
}
