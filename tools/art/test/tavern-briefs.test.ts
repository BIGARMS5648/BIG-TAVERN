import { readFileSync } from 'node:fs';
import { HEROES, TAVERN, TOKENS } from '@big-tavern/cards';
import { describe, expect, it } from 'vitest';
import { TAVERN_BRIEFS } from '../src/briefs/tavern';
import { PASTE_FILES } from '../src/files';
import { checkBrief, renderPasteFile } from '../src/paste';

describe('tavern briefs', () => {
  it('covers the hero, its ability, the welcome drink and every tavern card once, in order', () => {
    expect(HEROES.map((h) => h.id)).toContain('hero-tavern');
    expect(TOKENS.map((t) => t.id)).toContain('tok-welcome');
    expect(TAVERN_BRIEFS.map((b) => b.id)).toEqual(['hero-tavern', 'hero-tavern-ability', 'tok-welcome', ...TAVERN.map((c) => c.id)]);
  });
  it('passes checkBrief and uses square art for the hero images only', () => {
    for (const b of TAVERN_BRIEFS) {
      expect(() => checkBrief(b)).not.toThrow();
      expect(b.aspect, b.id).toBe(b.id.startsWith('hero-') ? '1:1' : '3:2');
    }
  });
  it('uses object or scene shots for non-minions and character shots for minions', () => {
    for (const c of TAVERN) expect(['object', 'scene'].includes(TAVERN_BRIEFS.find((b) => b.id === c.id)!.shot), c.id).toBe(c.type !== 'minion');
  });
  it('uses no background on more than 6 briefs', () => {
    const uses = new Map<string, number>();
    for (const b of TAVERN_BRIEFS) uses.set(b.background, (uses.get(b.background) ?? 0) + 1);
    expect(Math.max(...uses.values())).toBeLessThanOrEqual(6);
  });
  it('stays clear of gore and slapstick words', () => {
    for (const b of TAVERN_BRIEFS) expect(`${b.subject} ${b.background} ${b.focus ?? ''}`, b.id).not.toMatch(/\b(blood|bloody|gore|vomit|corpse|puke|red trickle|gash|gush|spurt)\b/i);
  });
  it('keeps quotes, digits and trailing periods out of the brief fields', () => {
    for (const b of TAVERN_BRIEFS) {
      for (const text of [b.subject, b.background, b.focus ?? '']) {
        expect(text, b.id).not.toMatch(/["“”‘’]/);
        expect(text, b.id).not.toMatch(/[0-9]/);
      }
      expect(b.background, b.id).not.toMatch(/\.\s*$/);
      expect(b.focus ?? '', b.id).not.toMatch(/\.\s*$/);
    }
  });
  it('the generated file is up to date', () => {
    const f = PASTE_FILES.find((f) => f.file === '03-tavern.md')!;
    expect(f.palette).toBe('tavern');
    const md = readFileSync(new URL('../../../art-prompts/03-tavern.md', import.meta.url), 'utf8');
    expect(md).toBe(renderPasteFile(f));
    expect(md).not.toContain('..');
  });
});
