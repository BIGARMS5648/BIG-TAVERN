// Manifest types and validation. The manifest is the committed input of the pipeline.
import { ATTACK_DEFAULTS, ATTACK_NAME } from './attack.js';
import { FAMILY_PRESETS, REQUIRED_BONES, RETARGET_MODES, RIG_FAMILIES, BODY_PARTS, isCanonicalBone } from './bones.js';
import type { BodyPart, CanonicalBone, RetargetMode, RigFamily } from './bones.js';
import { validateClipList, validateNameList, validateRecolour, validateRider, validateSpin } from './manifest-extras.js';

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

/** Library takes (`seq`, played back to back) of a clip library, retargeted onto the unit's rig. */
export type RetargetSource = { retarget: { lib: string; seq: string[]; mirror?: boolean } };

/**
 * A clip made in code, as whole-body motion of the `motion` node (never bone animation), for
 * models that lack the clip. On a rigged model the clip also holds every joint at the idle clip's
 * first frame (constant tracks), so the model shows its idle shape, not its rest pose. Distances
 * are world units (one board hex flat-to-flat = 1.0), +Z is the unit's forward and angles are in
 * degrees.
 * - attack: pulls back (windup), lunges forward, returns to rest; pitch about X at the base centre.
 *   Defaults: dur 0.7, windup { t 0.22, back 0.08, pitchDeg -6 }, lunge { t 0.38, fwd 0.30, pitchDeg 10 }.
 * - death: rolls about the forward axis around the bounds centre toward `side` ('right' = the
 *   unit's right, -X) and settles on the floor; `flip` makes it a full 180 degrees (it lands on its
 *   back) and `liftFrac` (of the unit's height) is how far it rises at mid-time before landing.
 *   Defaults: dur 0.9, rollDeg 85, side 'right', flip false, liftFrac 0.
 */
export type SynthSpec =
  | {
      kind: 'attack';
      dur?: number;
      windup?: { t?: number; back?: number; pitchDeg?: number };
      lunge?: { t?: number; fwd?: number; pitchDeg?: number };
    }
  | { kind: 'death'; dur?: number; rollDeg?: number; side?: 'left' | 'right'; flip?: boolean; liftFrac?: number };
export type SynthSource = { synth: SynthSpec };

/**
 * Where a clip comes from: a whole take (its name), a range inside a take, library takes
 * retargeted onto the unit, or motion made in code. Object variants are told apart by their exact
 * key sets; `clipSourceKind` is the single place that does it, so an object with a missing or an
 * extra key is 'unknown'.
 */
export type ClipSource = string | TakeRange | RetargetSource | SynthSource;

export type ClipSourceKind = 'take' | 'range' | 'retarget' | 'synth' | 'unknown';

const RANGE_KEYS = ['end', 'start', 'take'];
const RETARGET_KEYS = ['retarget'];
const SYNTH_KEYS = ['synth'];

function hasExactKeys(v: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(v).sort();
  return own.length === keys.length && own.every((k, i) => k === keys[i]);
}

export function clipSourceKind(src: unknown): ClipSourceKind {
  if (typeof src === 'string') return 'take';
  if (isRecord(src) && hasExactKeys(src, RANGE_KEYS)) return 'range';
  if (isRecord(src) && hasExactKeys(src, RETARGET_KEYS)) return 'retarget';
  if (isRecord(src) && hasExactKeys(src, SYNTH_KEYS)) return 'synth';
  return 'unknown';
}

export function isSynthSource(src: ClipSource | undefined): src is SynthSource {
  return clipSourceKind(src) === 'synth';
}

export function isRetargetSource(src: ClipSource | undefined): src is RetargetSource {
  return clipSourceKind(src) === 'retarget';
}

export const REST_POSES = ['bind', 'nodes', 'take0'] as const;
/** The rest reference of a rig: the skin bind pose, the node TRS, or the first frame of the first take. */
export type RestPose = (typeof REST_POSES)[number];

/**
 * How a rig maps onto the canonical bones, and how the retarget treats it. Source (library) and
 * target (unit) rigs must both be Y-up and face +Z in file space (left = +X); the retarget checks
 * the target's left upper leg against the right one and fails if they are the wrong way round.
 */
export type RigSpec = {
  /** Name preset; node names match after one `_<digits>` suffix is stripped. */
  family?: RigFamily;
  /** Exact node names; they override or complete the preset. */
  bones?: Partial<Record<CanonicalBone, string>>;
  /** The joint that receives translation; default the hips bone. */
  hips?: string;
  /** Rest reference; default 'bind'. */
  rest?: RestPose;
  /** Per body part: 'align' maps rest directions onto the library's T-pose, 'delta' keeps the rest posture. */
  modes?: Partial<Record<BodyPart, RetargetMode>>;
  /** Re-parents a joint (e.g. a prop rigged to the root) under a canonical bone, keeping its rest transform. */
  attach?: Record<string, CanonicalBone>;
  /**
   * 'none' drops the rotation channel of the hips joint from retargeted clips and keeps its
   * translation (bob and sway); for rigs whose hips carry a hull that must not turn. Default 'full'.
   */
  hipsRotation?: HipsRotation;
};
export const HIPS_ROTATIONS = ['full', 'none'] as const;
export type HipsRotation = (typeof HIPS_ROTATIONS)[number];

export type AssetSource = {
  url: string;
  author: string;
  licence: Licence;
  licenceQuote: string;
  retrieved: string;
};

export const UNIT_ROLES = ['unit', 'rider'] as const;
/**
 * What a unit entry is for. A 'unit' (default) is built into its own GLB. A 'rider' is only a part
 * of another unit: a machine names it in `rider`, and `build --all` does not write it as a unit of
 * its own. The entry stays in the manifest, so its source and credits are still listed. A rider
 * is built through the read, hide, clips (take, range, retarget), lockRoot and recolour steps and
 * is never normalised on its own, so its `heightClass` is ignored (give its natural class for the
 * record), and it needs only the clips idle and death.
 */
export type UnitRole = (typeof UNIT_ROLES)[number];

/**
 * Recolours the base-colour texture of every material whose name contains `material`
 * (case-insensitive); see recolour.ts. The form is told apart by its keys (mixing them is an error):
 * - ramp `{ material, dark, light }`: the texture's luminance is mapped onto a dark -> light ramp
 *   (0-1 RGB), so the whole material takes one colour;
 * - hue `{ material, hue, minSaturation?, shift }`: only the pixels whose HSV hue (degrees, 0-360)
 *   lies in `hue` ([from, to]; from > to wraps past 360, e.g. [330, 30] is red) and whose HSV
 *   saturation is at least `minSaturation` (0-1, default 0.2) have their hue turned by `shift`
 *   degrees; their saturation, value and alpha are kept and every other pixel is left as it is,
 *   so one part of a texture atlas can change colour.
 */
export type Recolour = RampRecolour | HueRecolour;
export type RampRecolour = { material: string; dark: [number, number, number]; light: [number, number, number] };
export type HueRecolour = { material: string; hue: [number, number]; minSaturation?: number; shift: number };

/** The hue form of a recolour (see Recolour). */
export function isHueRecolour(spec: Recolour): spec is HueRecolour {
  return 'hue' in spec;
}

/**
 * A rider (a unit entry with role 'rider') carried by a machine. The rider's root is the origin of
 * its own file (it is not centred, grounded or scaled first), the machine is fitted on its own and
 * the rider is merged after that, so the rider never changes the machine's footprint.
 * - All lengths are in the machine's own model units (the units of its file, before normalise
 *   scales them), whatever scale the attach node's own transform has; the axes of `offset` and
 *   `rotation` are those of the attach node, as it stands in the first frame of the machine's idle.
 * - `scale` is machine units per rider unit: 1 keeps the rider at the size of its file.
 * - Each standard clip becomes one animation: the machine's channels plus the rider's, the rider's
 *   time-scaled to the machine clip's duration so loops stay seamless; a clip only one side has is kept as it is.
 */
export type RiderSpec = {
  /** The id of the rider entry in the same manifest. */
  unit: string;
  /** Name of the node or bone of the machine (after `hide`) that carries the rider. */
  attach: string;
  /** The rider's root position in the attach node's frame. */
  offset: [number, number, number];
  /** The rider's [yaw, pitch, roll] in degrees (about the attach frame's Y, X and Z; yaw outermost: R = Ry * Rx * Rz). Default [0, 0, 0]. */
  rotation?: [number, number, number];
  scale: number;
  /**
   * Code-made forward bend of one rider bone during the machine's attack clips: `deg` at the lunge
   * time, eased in and out, composed with the rider's own rotation of that bone. Forward is the
   * rider's +Z after `rotation`. User-approved for gearworks riders.
   */
  lean?: { bone: string; deg: number };
};

/**
 * A code-made spin of one machine part during the attack clips: `turns` full turns about the
 * node's local `axis`, eased in and out over the clip, composed with its own rotation.
 * User-approved for gearworks machines.
 */
export type SpinSpec = { node: string; axis: 'x' | 'y' | 'z'; turns: number };

export type UnitEntry = {
  id: string;
  kind: 'unit';
  /** Default 'unit'. */
  role?: UnitRole;
  title: string;
  source: AssetSource;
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
  /** Needed by retarget clips. */
  rig?: RigSpec;
  /** Runs before the textures step (and on a rider before it is merged). */
  recolour?: Recolour[];
  /** A rider entry this machine carries; see RiderSpec. */
  rider?: RiderSpec;
  /** A machine part that spins during the attack; see SpinSpec. */
  spin?: SpinSpec;
  /**
   * Clips whose lowest point is lifted to the floor wherever the model sinks below y = 0 (see
   * ground.ts). Default: every clip of the unit; `[]` turns it off.
   */
  ground?: ClipName[];
  /**
   * Clips that end on the floor: when a listed clip's last frame is above y = 0, the whole unit is
   * lowered so that frame touches the floor, eased in over the second half of the clip (the first
   * half keeps its height), and any frame that would go below the floor is lifted back onto it.
   * Runs after `ground`, on the same top node. Default `['death']`; `[]` turns it off.
   */
  settle?: ClipName[];
  /**
   * Node or mesh names (exact; every node with the name, or carrying a mesh with the name, and all
   * nodes below it) left out of the lowest point that `ground` and `settle` measure, so such a part
   * (a held weapon that reaches the floor first) may dip below the floor while the body rests on
   * it. Each name must be in the model, or the build fails. Default none.
   */
  groundIgnore?: string[];
  /**
   * Clips that end with the unit off its tile (a long body falling backwards): the whole unit is
   * shifted horizontally so the x/z centre of its bounds at the last frame is on the tile centre,
   * eased in from 0 at the clip start (smoothstep). y is not changed. Runs after `lockDrift` and
   * before `ground` and `settle`. Default none.
   */
  recentre?: ClipName[];
  /**
   * Clips whose root joint loses its horizontal travel in the board frame (x, z; through the
   * joint's parent, so a Z-up export is handled), so the model stays over its tile; typically
   * `['death']`. Code-made clips are left alone (their bones only hold the idle pose).
   */
  lockDrift?: ClipName[];
  changes?: string[];
  usedBy: string[];
};

/** A shared animation library: build-time input for retarget clips, never shipped. */
export type ClipLibraryEntry = {
  id: string;
  kind: 'clipLibrary';
  title: string;
  source: AssetSource;
  file: string;
  rig: RigSpec;
};

export type ManifestEntry = UnitEntry | ClipLibraryEntry;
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

export type Err = (field: string, msg: string) => void;
/** A retarget clip seen while validating a unit; its library is checked once every entry is known. */
type LibraryRef = { err: Err; field: string; lib: string };
/** A `rider.unit` seen while validating a unit; the rider entry is checked once every entry is known. */
type RiderRef = { err: Err; unit: string; self: string };
type Refs = { libraries: LibraryRef[]; riders: RiderRef[] };

function validateEntry(raw: unknown, index: number, seen: Set<string>, errors: string[], refs: Refs): void {
  if (!isRecord(raw)) {
    errors.push(`assets[${index}]: must be an object`);
    return;
  }
  const id = typeof raw.id === 'string' ? raw.id : '';
  const at = id !== '' ? `"${id}"` : `assets[${index}]`;
  const err: Err = (field, msg) => {
    errors.push(`${at}: ${field} ${msg}`);
  };

  if (!nonEmptyString(raw.id) || !ID_RE.test(raw.id)) err('id', 'must be lowercase words joined by single hyphens');
  else if (seen.has(raw.id)) err('id', `is a duplicate id "${raw.id}"`);
  else seen.add(raw.id);

  if (raw.kind !== 'unit' && raw.kind !== 'clipLibrary') err('kind', 'must be "unit" or "clipLibrary"');
  if (!nonEmptyString(raw.title)) err('title', 'must be a non-empty string');
  validateSourceAndFile(raw, err);
  if (raw.kind === 'clipLibrary') {
    if (raw.rig === undefined) err('rig', 'is required on a clip library');
    else validateRig(raw.rig, err, false);
    return;
  }
  validateUnit(raw, err, refs);
}

function validateSourceAndFile(raw: Record<string, unknown>, err: Err): void {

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
  if (typeof raw.file !== 'string' || !raw.file.startsWith('assets/source/') || raw.file.includes('..')) {
    err('file', 'must be a path starting with assets/source/');
  }
}

/** Fields that a rider entry, which is only a part of another unit, must not have. */
const NOT_ON_A_RIDER = ['rider', 'spin', 'ground', 'settle', 'groundIgnore', 'recentre', 'lockDrift', 'face', 'fit'] as const;
const RIDER_CLIPS: readonly string[] = ['idle', 'death'];

function validateUnit(raw: Record<string, unknown>, err: Err, refs: Refs): void {
  if (raw.role !== undefined && !(UNIT_ROLES as readonly unknown[]).includes(raw.role)) err('role', `must be one of ${UNIT_ROLES.join(', ')}`);
  const isRider = raw.role === 'rider';
  if (isRider) {
    for (const key of NOT_ON_A_RIDER) if (raw[key] !== undefined) err(key, 'is not allowed on a rider (it is a part of another unit, not built on its own)');
  }
  if (raw.credits !== undefined && !isStringArray(raw.credits)) err('credits', 'must be an array of strings');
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
  let retargets = 0;
  if (!isRecord(raw.clips)) err('clips', 'must be an object');
  else {
    for (const [name, value] of Object.entries(raw.clips)) {
      clipNames.push(name);
      if (!CLIP_NAMES.has(name)) {
        err(`clips.${name}`, 'is not a known clip name');
        continue;
      }
      validateClipSource(value, name, `clips.${name}`, err);
      if (isRider && clipSourceKind(value) === 'synth') err(`clips.${name}`, 'is a synth clip, which a rider cannot have (synth moves the whole unit, so it belongs to the machine)');
      if (clipSourceKind(value) === 'retarget') {
        retargets++;
        const lib = (value as { retarget: Record<string, unknown> }).retarget.lib;
        if (nonEmptyString(lib)) refs.libraries.push({ err, field: `clips.${name}`, lib });
      }
    }
    for (const req of isRider ? RIDER_CLIPS : REQUIRED_CLIPS) {
      if (!(req in raw.clips)) err(`clips.${req}`, 'is required');
    }
  }

  if (raw.lockRoot !== undefined) {
    if (!isStringArray(raw.lockRoot)) err('lockRoot', 'must be an array of clip names');
    else {
      for (const name of raw.lockRoot) {
        if (!clipNames.includes(name)) err('lockRoot', `names "${name}", which is not in clips`);
        else if (isRecord(raw.clips) && clipSourceKind(raw.clips[name]) === 'synth') {
          err('lockRoot', `names "${name}", which is a synth clip; lockRoot runs before synth makes it, so list only take, range or retarget clips`);
        }
      }
    }
  }

  if (raw.rig !== undefined) validateRig(raw.rig, err);
  else if (retargets > 0) err('rig', 'is required on a unit with retarget clips');

  if (raw.recolour !== undefined) validateRecolour(raw.recolour, err);
  if (raw.rider !== undefined) {
    const unit = validateRider(raw.rider, err);
    if (unit !== undefined && !isRider) refs.riders.push({ err, unit, self: typeof raw.id === 'string' ? raw.id : '' });
  }
  if (raw.spin !== undefined) validateSpin(raw.spin, err);
  if (raw.ground !== undefined) validateClipList(raw.ground, 'ground', clipNames, err);
  if (raw.settle !== undefined) validateClipList(raw.settle, 'settle', clipNames, err);
  if (raw.groundIgnore !== undefined) validateNameList(raw.groundIgnore, 'groundIgnore', err);
  if (raw.recentre !== undefined) validateClipList(raw.recentre, 'recentre', clipNames, err);
  if (raw.lockDrift !== undefined) validateClipList(raw.lockDrift, 'lockDrift', clipNames, err);
}

const RIG_KEYS: ReadonlySet<string> = new Set(['family', 'bones', 'hips', 'rest', 'modes', 'attach', 'hipsRotation']);

function validateRig(rig: unknown, err: Err, unit = true): void {
  if (!isRecord(rig)) {
    err('rig', 'must be an object');
    return;
  }
  for (const key of Object.keys(rig)) if (!RIG_KEYS.has(key)) err(`rig.${key}`, 'is not a rig field');
  if (rig.hipsRotation !== undefined) {
    if (!unit) err('rig.hipsRotation', 'is only allowed on a unit rig');
    else if (!(HIPS_ROTATIONS as readonly unknown[]).includes(rig.hipsRotation)) err('rig.hipsRotation', `must be one of ${HIPS_ROTATIONS.join(', ')}`);
  }
  let preset: Readonly<Partial<Record<CanonicalBone, string>>> = {};
  if (rig.family !== undefined) {
    if (!(RIG_FAMILIES as readonly unknown[]).includes(rig.family)) err('rig.family', `must be one of ${RIG_FAMILIES.join(', ')}`);
    else preset = FAMILY_PRESETS[rig.family as RigFamily];
  }
  const resolved = new Set<string>(Object.keys(preset));
  if (rig.bones !== undefined) {
    if (!isRecord(rig.bones)) err('rig.bones', 'must be an object of canonical bone -> node name');
    else {
      for (const [c, name] of Object.entries(rig.bones)) {
        if (!isCanonicalBone(c)) err(`rig.bones.${c}`, 'is not a canonical bone');
        else if (!nonEmptyString(name)) err(`rig.bones.${c}`, 'must be a node name');
        else resolved.add(c);
      }
    }
  }
  for (const c of REQUIRED_BONES) {
    if (!resolved.has(c)) err('rig', `does not resolve ${c} (no family preset and no rig.bones entry)`);
  }
  if (rig.hips !== undefined && !nonEmptyString(rig.hips)) err('rig.hips', 'must be a node name');
  if (rig.rest !== undefined && !(REST_POSES as readonly unknown[]).includes(rig.rest)) err('rig.rest', `must be one of ${REST_POSES.join(', ')}`);
  if (rig.modes !== undefined) {
    if (!isRecord(rig.modes)) err('rig.modes', 'must be an object');
    else {
      for (const [part, mode] of Object.entries(rig.modes)) {
        if (!(BODY_PARTS as readonly string[]).includes(part)) err('rig.modes', `has an unknown body part "${part}" (expected ${BODY_PARTS.join(', ')})`);
        else if (!(RETARGET_MODES as readonly unknown[]).includes(mode)) err(`rig.modes.${part}`, `must be one of ${RETARGET_MODES.join(', ')}`);
      }
    }
  }
  if (rig.attach !== undefined) {
    if (!isRecord(rig.attach)) err('rig.attach', 'must be an object of node name -> canonical bone');
    else {
      for (const [name, c] of Object.entries(rig.attach)) {
        if (!isCanonicalBone(c)) err('rig.attach', `puts "${name}" under "${String(c)}", which is not a canonical bone`);
        else if (!resolved.has(c)) err('rig.attach', `puts "${name}" under ${c}, which the rig does not resolve`);
      }
    }
  }
}

function validateClipSource(value: unknown, clip: string, field: string, err: Err): void {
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
    case 'retarget': {
      const r = (value as { retarget: unknown }).retarget;
      if (!isRecord(r)) {
        err(field, 'retarget must be an object { lib, seq, mirror? }');
        return;
      }
      for (const key of Object.keys(r)) if (!['lib', 'seq', 'mirror'].includes(key)) err(field, `retarget has an unknown key "${key}"`);
      if (!nonEmptyString(r.lib)) err(field, 'retarget needs a lib (a clip library id)');
      if (!isStringArray(r.seq) || r.seq.length === 0 || r.seq.some((t) => t === '')) err(field, 'retarget seq must be a non-empty list of take names');
      if (r.mirror !== undefined && typeof r.mirror !== 'boolean') err(field, 'retarget mirror must be true or false');
      return;
    }
    case 'synth':
      validateSynth((value as { synth: unknown }).synth, clip, field, err);
      return;
    default:
      err(field, 'has an unsupported clip source (expected a take name, { take, start, end }, { retarget } or { synth })');
  }
}


/** Checks one optional number key of a synth object. */
function checkNumber(o: Record<string, unknown>, key: string, field: string, err: Err, ok: (n: number) => boolean, rule: string, prefix = ''): number | undefined {
  const v = o[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || !ok(v)) {
    err(field, `${prefix}${key} must be ${rule}`);
    return undefined;
  }
  return v;
}

function checkKeys(o: Record<string, unknown>, allowed: readonly string[], field: string, err: Err): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) err(field, `has an unknown key "${k}"`);
}

function validateSynth(spec: unknown, clip: string, field: string, err: Err): void {
  if (!isRecord(spec)) {
    err(field, 'synth must be an object { kind, ... }');
    return;
  }
  if (spec.kind === 'attack') {
    if (!ATTACK_NAME.test(clip)) err(field, 'the attack kind is only allowed on attack..attack9');
    checkKeys(spec, ['kind', 'dur', 'windup', 'lunge'], field, err);
    const dur = checkNumber(spec, 'dur', field, err, (n) => n > 0, 'a number > 0') ?? ATTACK_DEFAULTS.dur;
    const phase = (key: 'windup' | 'lunge', keys: readonly string[]): number => {
      const def = ATTACK_DEFAULTS[key].t;
      const v = spec[key];
      let t: number | undefined;
      if (v !== undefined && !isRecord(v)) err(field, `${key} must be an object`);
      else if (v !== undefined) {
        checkKeys(v, keys, `${field}.${key}`, err);
        t = checkNumber(v, 't', field, err, (n) => n >= 0 && n < dur, `a number in [0, dur = ${dur})`, `${key}.`);
        keys.filter((k) => k !== 't').forEach((k) => checkNumber(v, k, field, err, () => true, 'a finite number', `${key}.`));
      }
      // a default time must lie inside the clip too (a given one was checked above)
      if (t === undefined && !(def < dur) && !(isRecord(v) && v.t !== undefined)) err(field, `${key}.t defaults to ${def}, which is not inside dur (${dur}); set ${key}.t`);
      return t ?? def;
    };
    const wt = phase('windup', ['t', 'back', 'pitchDeg']);
    const lt = phase('lunge', ['t', 'fwd', 'pitchDeg']);
    if (!(wt < lt)) err(field, `windup.t (${wt}) must be < lunge.t (${lt})`);
  } else if (spec.kind === 'death') {
    if (clip !== 'death') err(field, 'the death kind is only allowed on death');
    checkKeys(spec, ['kind', 'dur', 'rollDeg', 'side', 'flip', 'liftFrac'], field, err);
    checkNumber(spec, 'dur', field, err, (n) => n > 0, 'a number > 0');
    checkNumber(spec, 'rollDeg', field, err, (n) => n > 0 && n <= 180, 'a number in (0, 180]');
    checkNumber(spec, 'liftFrac', field, err, (n) => n >= 0 && n <= 1, 'a number in [0, 1]');
    if (spec.side !== undefined && spec.side !== 'left' && spec.side !== 'right') err(field, 'side must be "left" or "right"');
    if (spec.flip !== undefined && typeof spec.flip !== 'boolean') err(field, 'flip must be true or false');
  } else {
    err(field, 'synth kind must be "attack" or "death"');
  }
}

export function isUnit(e: ManifestEntry): e is UnitEntry {
  return e.kind === 'unit';
}

export function isClipLibrary(e: ManifestEntry): e is ClipLibraryEntry {
  return e.kind === 'clipLibrary';
}

/** Validates parsed manifest JSON. Throws one error listing every problem. */
export function validateManifest(json: unknown): Manifest {
  const errors: string[] = [];
  if (!isRecord(json)) throw new Error('manifest: must be an object');
  if (json.version !== 1) errors.push('manifest: version must be 1');
  if (!Array.isArray(json.assets)) errors.push('manifest: assets must be an array');
  else {
    const seen = new Set<string>();
    const refs: Refs = { libraries: [], riders: [] };
    json.assets.forEach((e, i) => validateEntry(e, i, seen, errors, refs));
    const records = json.assets.filter(isRecord);
    const libraries = new Set(records.filter((e) => e.kind === 'clipLibrary').map((e) => e.id));
    for (const ref of refs.libraries) {
      if (!libraries.has(ref.lib)) ref.err(ref.field, `retargets from "${ref.lib}", which is not a clipLibrary entry`);
    }
    for (const ref of refs.riders) {
      const target = records.find((e) => e.id === ref.unit);
      if (ref.unit === ref.self) ref.err('rider.unit', 'names the unit itself; a machine cannot carry itself');
      else if (!target) ref.err('rider.unit', `names "${ref.unit}", which is not in the manifest`);
      else if (target.kind !== 'unit' || target.role !== 'rider') ref.err('rider.unit', `names "${ref.unit}", which is not a unit entry with role "rider"`);
    }
  }
  if (errors.length > 0) throw new Error(`invalid manifest:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  return json as unknown as Manifest;
}
