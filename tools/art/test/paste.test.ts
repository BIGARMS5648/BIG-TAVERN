import { describe, expect, it } from 'vitest';
import { PASTE_FILES } from '../src/files';
import { checkBrief, expectedImages, renderPasteFile } from '../src/paste';
import type { ArtBrief, PasteFile } from '../src/types';

const inventor: ArtBrief = { id: 'mc-wandering-inventor', aspect: '3:2', shot: 'waist', background: 'a rainy crossroads at dusk, a warmly lit tavern far behind',
  subject: 'A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard and brass goggles pushed up on his forehead, carrying a towering brass-and-oak backpack workshop and holding up a heavy spiral drill attachment with a proud, crooked grin.' };
const valve: ArtBrief = { id: 'mc-burst-safety-valve', aspect: '3:2', shot: 'object', focus: 'the bursting valve', background: 'a dark workshop lit from below by a furnace',
  subject: 'A riveted copper boiler at the exact instant its brass safety valve blows off, a violent jet of white steam and orange sparks erupting diagonally, the valve cap spinning away and a pressure gauge with plain tick marks jammed against the red end.' };
const file: PasteFile = { file: 'test.md', palette: 'machine', briefs: [inventor, valve] };

describe('paste file', () => {
  it('renders the work order, shared blocks and numbered items', () => {
    const md = renderPasteFile(file);
    expect(md.startsWith('I need 2 illustrations for a fantasy trading card game.')).toBe(true);
    expect(md).toContain('When I write "continue" or "계속", carry on with the next number.');
    expect(md).toContain('A warm rim light separates the subject from a darker, simplified background.');
    expect(md).toContain('Palette for every image:\nBrass, copper, blackened iron and oiled oak;');
    expect(md).toContain('#1 — landscape 3:2\nShot: waist-up medium shot from a slightly low angle, to give a sense of weight.\nSubject: A weathered');
    expect(md).toContain('#2 — landscape 3:2\nShot: no characters; one clear focal point: the bursting valve.\nSubject: No characters. A riveted');
    expect(md.trimEnd().endsWith('Start with #1 now.')).toBe(true);
  });
  it('keeps ids, quotes and Hangul (except the resume word) out of the file', () => {
    for (const f of [file, ...PASTE_FILES]) {
      const md = renderPasteFile(f);
      expect(md.replace('"계속"', '')).not.toMatch(/[ㄱ-힝]/);
      for (const b of f.briefs) expect(md).not.toContain(b.id);
    }
  });
  it.each([
    ['Hangul', { ...inventor, subject: inventor.subject + ' 발명가' }],
    ['a double quote', { ...inventor, background: 'a sign reading "BIG TAVERN"' }],
    ['a banned word', { ...inventor, background: 'a tavern in the style of Hearthstone' }],
    ['an object shot without focus', { ...valve, focus: undefined }],
    ['a card id', { ...inventor, background: 'next to mc-cog-bomb' }],
    ['a token id', { ...inventor, background: 'beside a tok-cog' }],
    ['its own id', { ...inventor, background: 'MC-Wandering-Inventor' }],
    ['a short subject', { ...inventor, subject: 'A dwarf inventor.' }],
  ])('rejects %s', (_, b) => expect(() => checkBrief(b as ArtBrief)).toThrow(/^brief mc-/));
  it('accepts ordinary hyphenated words', () => {
    const subject = 'A wind-up brass soldier with red-hot eyes and a one-eyed grin, a half-orc mechanic in iron-shod boots beside him, both standing in soot-dark light and looking toward the viewer with calm, patient confidence.';
    expect(() => checkBrief({ ...inventor, subject })).not.toThrow();
  });
  it('rejects duplicate ids and is deterministic', () => {
    expect(() => renderPasteFile({ ...file, briefs: [inventor, inventor] })).toThrow(/mc-wandering-inventor/);
    expect(renderPasteFile(file)).toBe(renderPasteFile(file));
    expect(expectedImages(file)).toEqual([{ id: 'mc-wandering-inventor', aspect: '3:2' }, { id: 'mc-burst-safety-valve', aspect: '3:2' }]);
  });
});
