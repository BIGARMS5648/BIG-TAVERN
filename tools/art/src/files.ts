import { MACHINE_BRIEFS } from './briefs/machine';
import { TAVERN_BRIEFS } from './briefs/tavern';
import type { PasteFile } from './types';

export const PASTE_FILES: PasteFile[] = [
  { file: '02-machine.md', palette: 'machine', briefs: MACHINE_BRIEFS },
  { file: '03-tavern.md', palette: 'tavern', briefs: TAVERN_BRIEFS },
];
