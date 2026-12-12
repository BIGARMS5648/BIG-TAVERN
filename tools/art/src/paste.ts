import { BANNED_WORDS, CARD_ART_RULES, CARD_ID_PREFIXES, HOW_TO_WORK, PALETTES, SHOT_LINES, STYLE_TEMPLATE, WORLD } from './blocks';
import type { Aspect, ArtBrief, ExpectedImage, PasteFile } from './types';

const ASPECT_LABEL: Record<Aspect, string> = { '3:2': 'landscape 3:2', '2:3': 'portrait 2:3', '1:1': 'square 1:1' };
const HANGUL = /[ㄱ-ㅎㅏ-ㅣ가-힣]/;
const ID_TOKEN = new RegExp(`\\b(?:${CARD_ID_PREFIXES.join('|')})-[a-z0-9]`, 'i');

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BANNED_RES = BANNED_WORDS.map((w) => new RegExp(`(?<![a-z0-9])${escapeRe(w)}(?![a-z0-9])`, 'i'));

export function checkBrief(b: ArtBrief): void {
  const fail = (reason: string): never => {
    throw new Error(`brief ${b.id}: ${reason}`);
  };
  if ((b.shot === 'object' || b.shot === 'scene') && !b.focus) fail(`${b.shot} shot needs a focus`);
  const fields: [string, string | undefined][] = [['subject', b.subject], ['background', b.background], ['focus', b.focus]];
  for (const [name, text] of fields) {
    if (text === undefined) continue;
    if (HANGUL.test(text)) fail(`${name} contains Hangul`);
    if (text.includes('"')) fail(`${name} contains a double quote`);
    for (const re of BANNED_RES) if (re.test(text)) fail(`${name} contains a banned word`);
    if (text.toLowerCase().includes(b.id.toLowerCase())) fail(`${name} contains the brief's own id`);
    if (ID_TOKEN.test(text)) fail(`${name} contains a card-id-like token`);
  }
  const words = b.subject.trim().split(/\s+/).filter(Boolean).length;
  if (words < 30 || words > 90) fail(`subject has ${words} words, needs 30-90`);
}

export function expectedImages(f: PasteFile): ExpectedImage[] {
  return f.briefs.map((b) => ({ id: b.id, aspect: b.aspect }));
}

export function renderPasteFile(f: PasteFile): string {
  const seen = new Set<string>();
  for (const b of f.briefs) {
    if (seen.has(b.id)) throw new Error(`brief ${b.id}: duplicate id in ${f.file}`);
    seen.add(b.id);
    checkBrief(b);
  }
  const palette = PALETTES[f.palette];
  const items = f.briefs.map((b, i) => {
    // Machines and automatons are not people, so an object shot may show them; a scene may hold secondary people.
    const shot =
      b.shot === 'object' ? `no people; one clear focal point: ${b.focus}.`
      : b.shot === 'scene' ? `wide scene; one clear focal point: ${b.focus}; any people in it stay secondary to the focal point.`
      : SHOT_LINES[b.shot];
    const subject = b.shot === 'object' ? `No people. ${b.subject}` : b.subject;
    return [`#${i + 1} — ${ASPECT_LABEL[b.aspect]}`, `Shot: ${shot}`, `Subject: ${subject}`, `Background: ${b.background}.`].join('\n');
  });
  const blocks = [
    `I need ${f.briefs.length} illustrations for a fantasy trading card game. Create them one at a time, in the numbered order below, starting with #1 right now.`,
    ['How to work:', ...HOW_TO_WORK.map((l) => `- ${l}`)].join('\n'),
    `Shared style for every image:\n${STYLE_TEMPLATE.replace('{rim}', palette.rim).replace('{focus}', 'subject')}`,
    `Palette for every image:\n${palette.text}`,
    `World:\n${WORLD}`,
    ['Shared rules for every image:', ...CARD_ART_RULES.map((l) => `- ${l}`)].join('\n'),
    ...items,
    'Start with #1 now.',
  ];
  return blocks.join('\n\n') + '\n';
}
