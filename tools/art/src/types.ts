export type Aspect = '3:2' | '2:3' | '1:1';
export type Shot = 'bust' | 'waist' | 'knee' | 'full' | 'object' | 'scene';
export type PaletteId = 'machine' | 'tavern' | 'undead' | 'beast' | 'arcane' | 'rogue' | 'neutral';

export interface Palette {
  rim: 'warm' | 'cold';
  text: string;
}

/** `focus` is required for `object` and `scene` shots. */
export interface ArtBrief {
  id: string;
  aspect: Aspect;
  shot: Shot;
  subject: string;
  background: string;
  focus?: string;
}

export interface PasteFile {
  file: string;
  palette: PaletteId;
  briefs: ArtBrief[];
}

export interface ExpectedImage {
  id: string;
  aspect: Aspect;
}
