// Manifest types and validation. The manifest is the committed input of the pipeline.

export const LICENCES = [
  'CC0-1.0',
  'CC-BY-3.0',
  'CC-BY-4.0',
  'CC-BY-SA-3.0',
  'CC-BY-SA-4.0',
  'OGA-BY-3.0',
  'CC-BY-NC-3.0',
  'CC-BY-NC-4.0',
] as const;
export type Licence = (typeof LICENCES)[number];

export const HEIGHT_CLASSES = ['small', 'normal', 'large', 'huge'] as const;
export type HeightClass = (typeof HEIGHT_CLASSES)[number];

export const REQUIRED_CLIPS = ['idle', 'move', 'attack', 'death'] as const;
export const OPTIONAL_CLIPS = ['attack2', 'attack3', 'attack4', 'attack5', 'attack6', 'attack7', 'attack8', 'attack9', 'cast', 'hit', 'victory'] as const;
export type ClipName = (typeof REQUIRED_CLIPS)[number] | (typeof OPTIONAL_CLIPS)[number];
const CLIP_NAMES: ReadonlySet<string> = new Set<string>([...REQUIRED_CLIPS, ...OPTIONAL_CLIPS]);

export const FITS = ['height', 'max'] as const;
/** How a unit is scaled to its height class: by its height, or by its largest bounds dimension. */
export type Fit = (typeof FITS)[number];

/** A time range inside a take of the source file (seconds). */
export type TakeRange = { take: string; start: number; end: number };

/**
 * Where a clip comes from: a whole take (its name) or a range inside a take.
 * Object variants are told apart by their exact key sets; `clipSourceKind` is the single place
 * that does it, so an object with a missing or an extra key is 'unknown'.
 */
export type ClipSource = string | TakeRange;

export type ClipSourceKind = 'take' | 'range' | 'unknown';

const RANGE_KEYS = ['end', 'start', 'take'];

function hasExactKeys(v: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(v).sort();
  return own.length === keys.length && own.every((k, i) => k === keys[i]);
}

export function clipSourceKind(src: unknown): ClipSourceKind {
  if (typeof src === 'string') return 'take';
  if (isRecord(src) && hasExactKeys(src, RANGE_KEYS)) return 'range';
  return 'unknown';
}

export type UnitSource = {
  url: string;
  author: string;
  licence: Licence;
  licenceQuote: string;
  retrieved: string;
};

export type UnitEntry = {
  id: string;
  kind: 'unit';
  title: string;
  source: UnitSource;
  credits?: string[];
  file: string;
  heightClass: HeightClass;
  /** How the model is scaled to its height class; default 'height'. */
  fit?: Fit;
  face?: number;
  hide?: string[];
  /** The required clips (idle, move, attack, death) are checked by validateManifest. */
  clips: Partial<Record<ClipName, ClipSource>>;
  lockRoot?: ClipName[];
  rootJoint?: string;
  changes?: string[];
  usedBy: string[];
};

export type ManifestEntry = UnitEntry;
export type Manifest = { version: 1; assets: ManifestEntry[] };

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a YYYY-MM-DD string that names a real calendar day. */
function isCalendarDate(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function validateEntry(raw: unknown, index: number, seen: Set<string>, errors: string[]): void {
  if (!isRecord(raw)) {
    errors.push(`assets[${index}]: must be an object`);
    return;
  }
  const id = typeof raw.id === 'string' ? raw.id : '';
  const at = id !== '' ? `"${id}"` : `assets[${index}]`;
  const err = (field: string, msg: string): void => {
    errors.push(`${at}: ${field} ${msg}`);
  };

  if (!nonEmptyString(raw.id) || !ID_RE.test(raw.id)) err('id', 'must be lowercase words joined by single hyphens');
  else if (seen.has(raw.id)) err('id', `is a duplicate id "${raw.id}"`);
  else seen.add(raw.id);

  if (raw.kind !== 'unit') err('kind', 'must be "unit"');
  if (!nonEmptyString(raw.title)) err('title', 'must be a non-empty string');

  const src = raw.source;
  if (!isRecord(src)) err('source', 'must be an object');
  else {
    if (!nonEmptyString(src.url) || !src.url.startsWith('https://')) err('source.url', 'must be an https URL');
    if (!nonEmptyString(src.author)) err('source.author', 'must be a non-empty string');
    if (!(LICENCES as readonly unknown[]).includes(src.licence)) {
      err('source.licence', `must be one of ${LICENCES.join(', ')}`);
    }
    if (!nonEmptyString(src.licenceQuote)) err('source.licenceQuote', 'must be the licence text, verbatim');
    if (!isCalendarDate(src.retrieved)) err('source.retrieved', 'must be a real calendar date written YYYY-MM-DD');
  }

  if (raw.credits !== undefined && !isStringArray(raw.credits)) err('credits', 'must be an array of strings');
  if (typeof raw.file !== 'string' || !raw.file.startsWith('assets/source/') || raw.file.includes('..')) {
    err('file', 'must be a path starting with assets/source/');
  }
  if (!(HEIGHT_CLASSES as readonly unknown[]).includes(raw.heightClass)) {
    err('heightClass', `must be one of ${HEIGHT_CLASSES.join(', ')}`);
  }
  if (raw.fit !== undefined && !(FITS as readonly unknown[]).includes(raw.fit)) err('fit', `must be one of ${FITS.join(', ')}`);
  if (raw.face !== undefined && (typeof raw.face !== 'number' || !Number.isInteger(raw.face))) {
    err('face', 'must be an integer number of degrees');
  }
  if (raw.hide !== undefined && !isStringArray(raw.hide)) err('hide', 'must be an array of strings');
  if (raw.rootJoint !== undefined && !nonEmptyString(raw.rootJoint)) err('rootJoint', 'must be a non-empty string');
  if (raw.changes !== undefined && !isStringArray(raw.changes)) err('changes', 'must be an array of strings');
  if (!isStringArray(raw.usedBy)) err('usedBy', 'must be an array of strings');

  const clipNames: string[] = [];
  if (!isRecord(raw.clips)) err('clips', 'must be an object');
  else {
    for (const [name, value] of Object.entries(raw.clips)) {
      clipNames.push(name);
      if (!CLIP_NAMES.has(name)) {
        err(`clips.${name}`, 'is not a known clip name');
        continue;
      }
      validateClipSource(value, `clips.${name}`, err);
    }
    for (const req of REQUIRED_CLIPS) {
      if (!(req in raw.clips)) err(`clips.${req}`, 'is required');
    }
  }

  if (raw.lockRoot !== undefined) {
    if (!isStringArray(raw.lockRoot)) err('lockRoot', 'must be an array of clip names');
    else {
      for (const name of raw.lockRoot) {
        if (!clipNames.includes(name)) err('lockRoot', `names "${name}", which is not in clips`);
      }
    }
  }
}

function validateClipSource(value: unknown, field: string, err: (field: string, msg: string) => void): void {
  switch (clipSourceKind(value)) {
    case 'take':
      if (value === '') err(field, 'take name must not be empty');
      return;
    case 'range': {
      const r = value as Record<string, unknown>;
      const { take, start, end } = r;
      if (!nonEmptyString(take)) err(field, 'range needs a take name');
      if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) {
        err(field, 'range start and end must be numbers');
      } else if (start < 0 || start >= end) {
        err(field, 'range must satisfy 0 <= start < end');
      }
      return;
    }
    default:
      err(field, 'has an unsupported clip source (expected a take name or { take, start, end })');
  }
}

/** Validates parsed manifest JSON. Throws one error listing every problem. */
export function validateManifest(json: unknown): Manifest {
  const errors: string[] = [];
  if (!isRecord(json)) throw new Error('manifest: must be an object');
  if (json.version !== 1) errors.push('manifest: version must be 1');
  if (!Array.isArray(json.assets)) errors.push('manifest: assets must be an array');
  else {
    const seen = new Set<string>();
    json.assets.forEach((e, i) => validateEntry(e, i, seen, errors));
  }
  if (errors.length > 0) throw new Error(`invalid manifest:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  return json as unknown as Manifest;
}
