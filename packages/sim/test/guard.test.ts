import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FORBIDDEN =
  /Math\.(random|sin|cos|tan|exp|log|pow|sqrt|hypot|atan2)\b|\bDate\b|performance\.|setTimeout|setInterval/;

// R33: packages/ai/src follows the same rules (the bot runs in the server and the browser).
const SRC_DIRS = [join(import.meta.dirname, '..', 'src'), join(import.meta.dirname, '..', '..', 'ai', 'src')];

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return tsFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

describe('determinism guard', () => {
  it('sim and ai sources use no nondeterministic APIs', () => {
    for (const dir of SRC_DIRS) {
      const files = tsFiles(dir);
      expect(files.length, `no .ts files found in ${dir}`).toBeGreaterThan(0);
      expect(files.filter((f) => FORBIDDEN.test(readFileSync(f, 'utf8')))).toEqual([]);
    }
  });

  it('forbidden-API regex fires on Math.random()', () => {
    expect(FORBIDDEN.test('Math.random()')).toBe(true);
  });
});
