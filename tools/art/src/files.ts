import { MACHINE_BRIEFS } from './briefs/machine';
import { TAVERN_BRIEFS } from './briefs/tavern';
import type { ExpectedImage, PasteFile } from './types';

export const PASTE_FILES: PasteFile[] = [
  { file: '02-machine.md', palette: 'machine', briefs: MACHINE_BRIEFS },
  { file: '03-tavern.md', palette: 'tavern', briefs: TAVERN_BRIEFS },
];

/** The images of art-prompts/01-frames.md, in its order. */
export const UI_IMAGES: ExpectedImage[] = [
  { id: 'frame-minion', aspect: '2:3' },
  { id: 'frame-spell', aspect: '2:3' },
  { id: 'frame-trap', aspect: '2:3' },
  { id: 'frame-equipment', aspect: '2:3' },
  { id: 'card-back', aspect: '2:3' },
  { id: 'board', aspect: '3:2' },
  { id: 'hero-frame', aspect: '1:1' },
  { id: 'sheet-gems', aspect: '3:2' },
  { id: 'sheet-marks', aspect: '1:1' },
  { id: 'sheet-buttons', aspect: '3:2' },
  { id: 'sheet-hud', aspect: '3:2' },
];
