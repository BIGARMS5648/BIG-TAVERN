import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FORBIDDEN =
  /Math\.(random|sin|cos|tan|exp|log|pow|sqrt|hypot|atan2)\b|\bDate\b|performance\.|setTimeout|setInterval/;

const SRC_DIR = join(import.meta.dirname, '..', 'src');

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return tsFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

describe('determinism guard', () => {
  it('sim source uses no nondeterministic APIs', () => {
    const offenders = tsFiles(SRC_DIR).filter((f) => FORBIDDEN.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('forbidden-API regex fires on Math.random()', () => {
    expect(FORBIDDEN.test('Math.random()')).toBe(true);
  });
});
