export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

export interface Rng {
  state: RngState;
  /** Next uint32. */
  next(): number;
  /** Integer in [0, n). */
  int(n: number): number;
  /** True with probability bp / 10000. */
  chance(bp: number): boolean;
  pick<T>(xs: readonly T[]): T;
  /** In-place Fisher-Yates shuffle. */
  shuffle<T>(xs: T[]): void;
}

/** splitmix32 step: advances the counter and returns a mixed uint32. */
function splitmix32(s: number): { s: number; out: number } {
  const ns = (s + 0x9e3779b9) >>> 0;
  let z = ns;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return { s: ns, out: (z ^ (z >>> 16)) >>> 0 };
}

/** Mixes a seed with ordered tags into a new uint32 seed. */
export function deriveSeed(seed: number, ...tags: number[]): number {
  let h = splitmix32(seed >>> 0).out;
  for (const t of tags) {
    h = splitmix32((h ^ (t >>> 0)) >>> 0).out;
    h = splitmix32((h + 0x7f4a7c15) >>> 0).out;
  }
  return h;
}

/** Wraps a state object; it is advanced in place (sfc32). */
export function rngFrom(state: RngState): Rng {
  const next = (): number => {
    const t = (((state.a + state.b) >>> 0) + state.d) >>> 0;
    state.d = (state.d + 1) >>> 0;
    state.a = (state.b ^ (state.b >>> 9)) >>> 0;
    state.b = (state.c + (state.c << 3)) >>> 0;
    state.c = (((state.c << 21) | (state.c >>> 11)) + t) >>> 0;
    return t;
  };
  const int = (n: number): number => Math.floor((next() / 4294967296) * n);
  return {
    state,
    next,
    int,
    chance: (bp) => int(10000) < bp,
    pick: <T>(xs: readonly T[]): T => xs[int(xs.length)] as T,
    shuffle: <T>(xs: T[]): void => {
      for (let i = xs.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const tmp = xs[i] as T;
        xs[i] = xs[j] as T;
        xs[j] = tmp;
      }
    },
  };
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0;
  const draw = (): number => {
    const r = splitmix32(s);
    s = r.s;
    return r.out;
  };
  const state: RngState = { a: draw(), b: draw(), c: draw(), d: 1 };
  const rng = rngFrom(state);
  for (let i = 0; i < 12; i++) rng.next();
  return rng;
}
