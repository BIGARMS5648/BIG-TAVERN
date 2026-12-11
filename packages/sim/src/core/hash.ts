/** 32-bit FNV-1a over a stream of uint32 values and characters. */
export class Fnv32 {
  private h = 0x811c9dc5;

  private byte(b: number): void {
    this.h = Math.imul(this.h ^ (b & 0xff), 0x01000193) >>> 0;
  }

  add(n: number): void {
    if (!Number.isInteger(n)) throw new Error(`hash: ${String(n)} is not an integer`);
    // Fold into 32 bits, plus the high part for large values.
    const lo = n >>> 0;
    const hi = Math.floor(n / 4294967296) >>> 0;
    for (const w of [lo, hi]) {
      this.byte(w);
      this.byte(w >>> 8);
      this.byte(w >>> 16);
      this.byte(w >>> 24);
    }
  }

  addStr(s: string): void {
    this.add(s.length);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      this.byte(c);
      this.byte(c >>> 8);
    }
  }

  hex(): string {
    return this.h.toString(16).padStart(8, '0');
  }
}

/** Feeds plain JSON into a running hash (object keys in sorted order). */
export function feedJson(f: Fnv32, v: unknown): void {
  if (v === null) {
    f.addStr('n');
  } else if (typeof v === 'number') {
    f.addStr('#');
    f.add(v);
  } else if (typeof v === 'string') {
    f.addStr('s');
    f.addStr(v);
  } else if (typeof v === 'boolean') {
    f.addStr(v ? 't' : 'f');
  } else if (Array.isArray(v)) {
    f.addStr('[');
    f.add(v.length);
    for (const x of v) feedJson(f, x);
  } else if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    f.addStr('{');
    f.add(keys.length);
    for (const k of keys) {
      f.addStr(k);
      feedJson(f, o[k]);
    }
  }
}

/** Stable hash of plain JSON, independent of object key order. */
export function hashJson(v: unknown): string {
  const f = new Fnv32();
  feedJson(f, v);
  return f.hex();
}
