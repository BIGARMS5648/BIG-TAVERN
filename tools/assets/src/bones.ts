// Canonical humanoid bones, the rig-family name presets and the bone relations the retarget uses.

export type Side = 'L' | 'R';
export const SIDES: readonly Side[] = ['L', 'R'];

const TRUNK = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'] as const;
const LIMBS = ['shoulder', 'upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'] as const;
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const PHALANGES = [1, 2, 3] as const;

type Trunk = (typeof TRUNK)[number];
type Limb = (typeof LIMBS)[number];
type Finger = (typeof FINGERS)[number];
type Phalanx = (typeof PHALANGES)[number];

/** Canonical bone names: the trunk, then per side (L/R suffix) the limbs and three joints per finger. */
export type CanonicalBone = Trunk | `${Limb}${Side}` | `${Finger}${Phalanx}${Side}`;

function sided(make: (side: Side, lower: 'l' | 'r') => [CanonicalBone, string][]): [CanonicalBone, string][] {
  return [...make('L', 'l'), ...make('R', 'r')];
}

function fingerJoints(side: Side, name: (finger: Finger, index: number, joint: Phalanx) => string): [CanonicalBone, string][] {
  const out: [CanonicalBone, string][] = [];
  FINGERS.forEach((f, i) => {
    for (const j of PHALANGES) out.push([`${f}${j}${side}`, name(f, i, j)]);
  });
  return out;
}

export const CANONICAL_BONES: readonly CanonicalBone[] = [
  ...TRUNK,
  ...SIDES.flatMap((s): CanonicalBone[] => [
    ...LIMBS.map((l): CanonicalBone => `${l}${s}`),
    ...FINGERS.flatMap((f) => PHALANGES.map((j): CanonicalBone => `${f}${j}${s}`)),
  ]),
];
const CANONICAL_SET: ReadonlySet<string> = new Set(CANONICAL_BONES);

export function isCanonicalBone(v: unknown): v is CanonicalBone {
  return typeof v === 'string' && CANONICAL_SET.has(v);
}

export const RIG_FAMILIES = ['rigify', 'unreal', 'humanik', 'biped'] as const;
export type RigFamily = (typeof RIG_FAMILIES)[number];

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Node names per family. Model files often carry a numeric suffix (`Character1_Hips_01`); presets
 * are matched after one `_<digits>` suffix is stripped (see `stripSuffix`).
 */
export const FAMILY_PRESETS: Readonly<Record<RigFamily, Readonly<Partial<Record<CanonicalBone, string>>>>> = {
  // Blender Rigify deform bones.
  rigify: Object.fromEntries([
    ['hips', 'DEF-hips'],
    ['spine', 'DEF-spine.001'],
    ['chest', 'DEF-spine.002'],
    ['upperChest', 'DEF-spine.003'],
    ['neck', 'DEF-neck'],
    ['head', 'DEF-head'],
    ...sided((S) => [
      [`shoulder${S}`, `DEF-shoulder.${S}`],
      [`upperArm${S}`, `DEF-upper_arm.${S}`],
      [`lowerArm${S}`, `DEF-forearm.${S}`],
      [`hand${S}`, `DEF-hand.${S}`],
      [`upperLeg${S}`, `DEF-thigh.${S}`],
      [`lowerLeg${S}`, `DEF-shin.${S}`],
      [`foot${S}`, `DEF-foot.${S}`],
      [`toes${S}`, `DEF-toe.${S}`],
      ...fingerJoints(S, (f, _i, j) => (f === 'thumb' ? `DEF-thumb.0${j}.${S}` : `DEF-f_${f}.0${j}.${S}`)),
    ]),
  ]),
  // Unreal mannequin.
  unreal: Object.fromEntries([
    ['hips', 'pelvis'],
    ['spine', 'spine_01'],
    ['chest', 'spine_02'],
    ['upperChest', 'spine_03'],
    ['neck', 'neck_01'],
    ['head', 'Head'],
    ...sided((S, s) => [
      [`shoulder${S}`, `clavicle_${s}`],
      [`upperArm${S}`, `upperarm_${s}`],
      [`lowerArm${S}`, `lowerarm_${s}`],
      [`hand${S}`, `hand_${s}`],
      [`upperLeg${S}`, `thigh_${s}`],
      [`lowerLeg${S}`, `calf_${s}`],
      [`foot${S}`, `foot_${s}`],
      [`toes${S}`, `ball_${s}`],
      ...fingerJoints(S, (f, _i, j) => `${f}_0${j}_${s}`),
    ]),
  ]),
  // Maya HumanIK.
  humanik: Object.fromEntries([
    ['hips', 'Character1_Hips'],
    ['spine', 'Character1_Spine'],
    ['chest', 'Character1_Spine1'],
    ['upperChest', 'Character1_Spine2'],
    ['neck', 'Character1_Neck'],
    ['head', 'Character1_Head'],
    ...sided((S) => {
      const w = S === 'L' ? 'Left' : 'Right';
      return [
        [`shoulder${S}`, `Character1_${w}Shoulder`],
        [`upperArm${S}`, `Character1_${w}Arm`],
        [`lowerArm${S}`, `Character1_${w}ForeArm`],
        [`hand${S}`, `Character1_${w}Hand`],
        [`upperLeg${S}`, `Character1_${w}UpLeg`],
        [`lowerLeg${S}`, `Character1_${w}Leg`],
        [`foot${S}`, `Character1_${w}Foot`],
        [`toes${S}`, `Character1_${w}ToeBase`],
        ...fingerJoints(S, (f, _i, j) => `Character1_${w}Hand${cap(f)}${j}`),
      ];
    }),
  ]),
  // 3ds Max Biped. Biped's Neck carries the clavicles, so it plays upperChest (there is no neck).
  biped: Object.fromEntries([
    ['hips', 'Bip001 Pelvis'],
    ['spine', 'Bip001 Spine'],
    ['chest', 'Bip001 Spine1'],
    ['upperChest', 'Bip001 Neck'],
    ['head', 'Bip001 Head'],
    ...sided((S) => [
      [`shoulder${S}`, `Bip001 ${S} Clavicle`],
      [`upperArm${S}`, `Bip001 ${S} UpperArm`],
      [`lowerArm${S}`, `Bip001 ${S} Forearm`],
      [`hand${S}`, `Bip001 ${S} Hand`],
      [`upperLeg${S}`, `Bip001 ${S} Thigh`],
      [`lowerLeg${S}`, `Bip001 ${S} Calf`],
      [`foot${S}`, `Bip001 ${S} Foot`],
      [`toes${S}`, `Bip001 ${S} Toe0`],
      ...fingerJoints(S, (_f, i, j) => `Bip001 ${S} Finger${i}${j === 1 ? '' : j - 1}`),
    ]),
  ]),
};

/** Strips one Sketchfab-style numeric suffix: `Character1_Hips_01` -> `Character1_Hips`. */
export function stripSuffix(name: string): string {
  return name.replace(/_\d+$/, '');
}

/** Canonical bones a rig must resolve: the hips and, per side, the upper leg, lower leg and foot. */
export const REQUIRED_BONES: readonly CanonicalBone[] = ['hips', ...SIDES.flatMap((s): CanonicalBone[] => [`upperLeg${s}`, `lowerLeg${s}`, `foot${s}`])];

function mapCanonical<T>(make: (c: CanonicalBone) => T): Record<CanonicalBone, T> {
  return Object.fromEntries(CANONICAL_BONES.map((c) => [c, make(c)])) as Record<CanonicalBone, T>;
}

const swapSide = (c: CanonicalBone, side: Side): CanonicalBone => `${c.slice(0, -1)}${side}` as CanonicalBone;

/** Direction children: the first one present in both rigs gives a bone's direction. */
export const CHILD: Readonly<Record<CanonicalBone, readonly CanonicalBone[]>> = mapCanonical((c): CanonicalBone[] => {
  switch (c) {
    case 'hips':
      return ['spine'];
    case 'spine':
      return ['chest', 'upperChest', 'neck', 'head'];
    case 'chest':
      return ['upperChest', 'neck', 'head'];
    case 'upperChest':
      return ['neck', 'head'];
    case 'neck':
      return ['head'];
    case 'head':
      return [];
  }
  const side = c.slice(-1) as Side;
  const base = c.slice(0, -1);
  const s = (b: string): CanonicalBone => `${b}${side}` as CanonicalBone;
  const next: Record<string, string[]> = {
    shoulder: ['upperArm'],
    upperArm: ['lowerArm'],
    lowerArm: ['hand'],
    hand: ['middle1', 'index1', 'ring1'],
    upperLeg: ['lowerLeg'],
    lowerLeg: ['foot'],
    foot: ['toes'],
    toes: [],
  };
  if (base in next) return next[base]!.map(s);
  const finger = base.slice(0, -1);
  const joint = Number(base.slice(-1));
  return joint < 3 ? [s(`${finger}${joint + 1}`)] : [];
});

/** Fallback parent: a bone with no direction child takes its nearest mapped ancestor's direction. */
export const PARENT: Readonly<Partial<Record<CanonicalBone, CanonicalBone>>> = (() => {
  const out: Partial<Record<CanonicalBone, CanonicalBone>> = { spine: 'hips', chest: 'spine', upperChest: 'chest', neck: 'upperChest', head: 'neck' };
  for (const S of SIDES) {
    const s = (b: string): CanonicalBone => `${b}${S}` as CanonicalBone;
    Object.assign(out, {
      [s('shoulder')]: 'upperChest',
      [s('upperArm')]: s('shoulder'),
      [s('lowerArm')]: s('upperArm'),
      [s('hand')]: s('lowerArm'),
      [s('upperLeg')]: 'hips',
      [s('lowerLeg')]: s('upperLeg'),
      [s('foot')]: s('lowerLeg'),
      [s('toes')]: s('foot'),
    });
    for (const f of FINGERS) for (const j of PHALANGES) out[s(`${f}${j}`)] = j > 1 ? s(`${f}${j - 1}`) : s('hand');
  }
  return out;
})();

export const BODY_PARTS = ['spine', 'legs', 'feet', 'arms'] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

/** The body part of a canonical bone; fingers count as arms. */
export function partOf(c: CanonicalBone): BodyPart {
  if ((TRUNK as readonly string[]).includes(c)) return 'spine';
  if (/^(foot|toes)/.test(c)) return 'feet';
  if (/^(upperLeg|lowerLeg)/.test(c)) return 'legs';
  return 'arms';
}

/** The same bone on the other side; trunk bones are their own mirror. */
export function mirrorOf(c: CanonicalBone): CanonicalBone {
  if (c.endsWith('L')) return swapSide(c, 'R');
  if (c.endsWith('R')) return swapSide(c, 'L');
  return c;
}

export const RETARGET_MODES = ['align', 'delta'] as const;
export type RetargetMode = (typeof RETARGET_MODES)[number];
export type RetargetModes = Partial<Record<BodyPart, RetargetMode>>;

/** Mode of a canonical bone: its part's mode; feet fall back to the legs' mode; default 'align'. */
export function modeOf(modes: RetargetModes | undefined, c: CanonicalBone): RetargetMode {
  const part = partOf(c);
  return modes?.[part] ?? (part === 'feet' ? modes?.legs : undefined) ?? 'align';
}
