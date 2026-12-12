import { readFileSync } from 'node:fs';
import { MACHINE } from '@big-tavern/cards';
import { describe, expect, it } from 'vitest';
import { MACHINE_BRIEFS } from '../src/briefs/machine';
import { PASTE_FILES } from '../src/files';
import { checkBrief, renderPasteFile } from '../src/paste';

describe('machine briefs', () => {
  it('covers the hero, its ability, the cog token and every machine card once, in order', () => {
    expect(MACHINE_BRIEFS.map((b) => b.id)).toEqual(['hero-machine', 'hero-machine-ability', 'tok-cog', ...MACHINE.map((c) => c.id)]);
  });
  it('passes checkBrief and uses square art for the hero images only', () => {
    for (const b of MACHINE_BRIEFS) {
      expect(() => checkBrief(b)).not.toThrow();
      expect(b.aspect, b.id).toBe(b.id.startsWith('hero-') ? '1:1' : '3:2');
    }
  });
  it('uses object or scene shots for non-minions and character shots for minions', () => {
    for (const c of MACHINE) expect(['object', 'scene'].includes(MACHINE_BRIEFS.find((b) => b.id === c.id)!.shot), c.id).toBe(c.type !== 'minion');
  });
  it('uses no background on more than 6 briefs', () => {
    const uses = new Map<string, number>();
    for (const b of MACHINE_BRIEFS) uses.set(b.background, (uses.get(b.background) ?? 0) + 1);
    expect(Math.max(...uses.values())).toBeLessThanOrEqual(6);
  });
  it('shows a tinker on at least half of the machine-tribe minions', () => {
    const machines = MACHINE.filter((c) => c.type === 'minion' && c.tribe === 'machine');
    const withTinker = machines.filter((c) =>
      /\b(tinker|engineer|mechanic|inventor|driver|rider|operator)\b/i.test(MACHINE_BRIEFS.find((b) => b.id === c.id)!.subject));
    expect(withTinker.length * 2).toBeGreaterThanOrEqual(machines.length);
  });
  it('keeps quotes, digits and trailing periods out of the brief fields', () => {
    for (const b of MACHINE_BRIEFS) {
      for (const text of [b.subject, b.background, b.focus ?? '']) {
        expect(text, b.id).not.toMatch(/["“”‘’]/);
        expect(text, b.id).not.toMatch(/[0-9]/);
      }
      expect(b.background, b.id).not.toMatch(/\.\s*$/);
      expect(b.focus ?? '', b.id).not.toMatch(/\.\s*$/);
    }
  });
  it('the generated file is up to date', () => {
    const f = PASTE_FILES.find((f) => f.file === '02-machine.md')!;
    const md = readFileSync(new URL('../../../art-prompts/02-machine.md', import.meta.url), 'utf8');
    expect(md).toBe(renderPasteFile(f));
    expect(md).not.toContain('..');
  });
});
