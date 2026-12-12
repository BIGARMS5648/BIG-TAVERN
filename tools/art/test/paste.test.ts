import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOW_TO_WORK } from '../src/blocks';
import { PASTE_FILES } from '../src/files';
import { checkBrief, expectedImages, renderPasteFile } from '../src/paste';
import type { ArtBrief, PasteFile } from '../src/types';

const inventor: ArtBrief = { id: 'mc-wandering-inventor', aspect: '3:2', shot: 'waist', background: 'a rainy crossroads at dusk, a warmly lit tavern far behind',
  subject: 'A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard and brass goggles pushed up on his forehead, carrying a towering brass-and-oak backpack workshop and holding up a heavy spiral drill attachment with a proud, crooked grin.' };
const valve: ArtBrief = { id: 'mc-burst-safety-valve', aspect: '3:2', shot: 'object', focus: 'the bursting valve', background: 'a dark workshop lit from below by a furnace',
  subject: 'A riveted copper boiler at the exact instant its brass safety valve blows off, a violent jet of white steam and orange sparks erupting diagonally, the valve cap spinning away and a pressure gauge with plain tick marks jammed against the red end.' };
const clamp: ArtBrief = { id: 'mc-clamp-trap', aspect: '3:2', shot: 'scene', focus: 'the snapping iron jaws', background: 'a narrow street before a workshop door',
  subject: 'A heavy spring-loaded iron clamp bursts up out of the cobblestones and bites shut around the front axle of a charging steam-driven battering ram, stopping it dead just short of a stout oak door.' };
const file: PasteFile = { file: 'test.md', palette: 'machine', briefs: [inventor, valve] };

describe('paste file', () => {
  it('uses the exact fixed blocks of the plan', () => {
    const md = renderPasteFile(file);
    expect(md).toContain('Shared style for every image:\nPremium cel-shaded fantasy illustration in a mature graphic-novel look. Confident dark ink outlines of varying weight. Two-to-three-step toon shading with soft ramps between the steps. Flat graphic colour areas with a few painted texture accents. A warm rim light separates the subject from a darker, simplified background. Heavy, solid forms. Not cute, not chibi, not anime.\n\n');
    expect(renderPasteFile({ ...file, palette: 'undead' })).toContain('A cold rim light separates the subject from');
    expect(md).toContain('World:\nAn original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. No modern objects.\n\n');
    expect(md).toContain([
      'Shared rules for every image:',
      '- No text, letters, numbers, logos, watermark or signature.',
      '- No border, frame, card layout, comic panels, speech bubbles or user interface.',
      '- Hands, faces and equipment anatomically and structurally correct.',
      '- Avoid cluttered, meaningless ornament.',
      '- Unless an item says otherwise: one clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side; the illustration fills the whole image edge to edge.',
      '',
      '#1 — ',
    ].join('\n'));
  });
  it('copies the How to work bullets of 01-frames.md letter for letter', () => {
    const frames = readFileSync(new URL('../../../art-prompts/01-frames.md', import.meta.url), 'utf8');
    const block = frames.split('How to work:\n')[1]!.split('\n\n')[0]!;
    expect(block).toBe(HOW_TO_WORK.map((l) => `- ${l}`).join('\n'));
    expect(renderPasteFile(file)).toContain(`How to work:\n${block}\n\n`);
  });
  it('renders the work order, shared blocks and numbered items', () => {
    const md = renderPasteFile(file);
    expect(md.startsWith('I need 2 illustrations for a fantasy trading card game.')).toBe(true);
    expect(md).toContain('When I write "continue" or "계속", carry on with the next number.');
    expect(md).toContain('A warm rim light separates the subject from a darker, simplified background.');
    expect(md).toContain('Palette for every image:\nBrass, copper, blackened iron and oiled oak;');
    expect(md).toContain('#1 — landscape 3:2\nShot: waist-up medium shot from a slightly low angle, to give a sense of weight.\nSubject: A weathered');
    expect(md).toContain('#2 — landscape 3:2\nShot: no people; one clear focal point: the bursting valve.\nSubject: No people. A riveted');
    expect(renderPasteFile({ ...file, briefs: [clamp] })).toContain(
      '#1 — landscape 3:2\nShot: wide scene; one clear focal point: the snapping iron jaws; any people in it stay secondary to the focal point.\nSubject: A heavy spring-loaded');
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
