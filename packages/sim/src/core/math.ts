export const BP = 10000;

/** Floor division (rounds toward negative infinity). */
export function idiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/** x * bp / 10000, floored. */
export function mulBp(x: number, bp: number): number {
  return idiv(x * bp, BP);
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
