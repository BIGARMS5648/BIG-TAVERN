import { describe, expect, it } from 'vitest';
import { validateManifest } from '../src/manifest.js';

function entry(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'brown-bear',
    kind: 'unit',
    title: 'Brown Bear',
    source: {
      url: 'https://example.org/models/brown-bear',
      author: 'Some Author',
      licence: 'CC-BY-4.0',
      licenceQuote: 'Attribution 4.0 International',
      retrieved: '2026-12-12',
    },
    file: 'assets/source/brown-bear.glb',
    heightClass: 'normal',
    clips: { idle: 'Idle', move: 'Run', attack: { take: 'Take 001', start: 1, end: 2 }, death: 'Die' },
    usedBy: [],
    ...over,
  };
}

function manifest(...entries: Record<string, unknown>[]): unknown {
  return { version: 1, assets: entries };
}

function errorOf(json: unknown): string {
  try {
    validateManifest(json);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('expected validateManifest to throw');
}

describe('validateManifest', () => {
  it('accepts the empty manifest', () => {
    expect(validateManifest({ version: 1, assets: [] })).toEqual({ version: 1, assets: [] });
  });

  it('accepts a valid entry with every optional field', () => {
    const json = manifest(
      entry({
        credits: ['Concept: A'],
        face: 90,
        hide: ['base'],
        lockRoot: ['move'],
        rootJoint: 'Hips',
        changes: ['Recoloured the cape'],
      }),
    );
    const m = validateManifest(json);
    expect(m.assets).toHaveLength(1);
    expect(m.assets[0]?.id).toBe('brown-bear');
  });

  it('rejects a wrong version or a non-array assets list', () => {
    expect(errorOf({ version: 2, assets: [] })).toMatch(/version/);
    expect(errorOf({ version: 1, assets: {} })).toMatch(/assets/);
    expect(errorOf(null)).toMatch(/manifest/);
  });

  it('rejects a bad id format', () => {
    expect(errorOf(manifest(entry({ id: 'Brown_Bear' })))).toMatch(/Brown_Bear.*id/s);
  });

  it('rejects duplicate ids', () => {
    expect(errorOf(manifest(entry(), entry()))).toMatch(/duplicate id "brown-bear"/);
  });

  it('rejects licences outside the whitelist', () => {
    const bad = { ...(entry().source as object), licence: 'CC-BY-ND-4.0' };
    expect(errorOf(manifest(entry({ source: bad })))).toMatch(/brown-bear.*source\.licence/s);
  });

  it('rejects a source file outside assets/source/', () => {
    expect(errorOf(manifest(entry({ file: 'elsewhere/x.glb' })))).toMatch(/brown-bear.*file/s);
  });

  it('rejects missing required clips', () => {
    const msg = errorOf(manifest(entry({ clips: { idle: 'Idle' } })));
    expect(msg).toMatch(/clips\.move/);
    expect(msg).toMatch(/clips\.attack/);
    expect(msg).toMatch(/clips\.death/);
  });

  it('rejects unknown clip names', () => {
    const clips = { idle: 'a', move: 'b', attack: 'c', death: 'd', dance: 'e' };
    expect(errorOf(manifest(entry({ clips })))).toMatch(/clips\.dance/);
  });

  it('accepts attack2..attack9, cast, hit and victory', () => {
    const clips = { idle: 'a', move: 'b', attack: 'c', death: 'd', attack2: 'e', attack9: 'f', cast: 'g', hit: 'h', victory: 'i' };
    expect(() => validateManifest(manifest(entry({ clips })))).not.toThrow();
  });

  it('rejects an attack1 clip name', () => {
    const clips = { idle: 'a', move: 'b', attack: 'c', death: 'd', attack1: 'e' };
    expect(errorOf(manifest(entry({ clips })))).toMatch(/clips\.attack1/);
  });

  it('rejects ranges with start >= end or negative start', () => {
    const clips = { idle: 'a', move: 'b', death: 'd', attack: { take: 'T', start: 2, end: 2 } };
    expect(errorOf(manifest(entry({ clips })))).toMatch(/clips\.attack/);
    const neg = { idle: 'a', move: 'b', death: 'd', attack: { take: 'T', start: -1, end: 2 } };
    expect(errorOf(manifest(entry({ clips: neg })))).toMatch(/clips\.attack/);
  });

  it('rejects clip sources of an unknown shape', () => {
    const clips = { idle: 'a', move: 'b', death: 'd', attack: { foo: 1 } };
    expect(errorOf(manifest(entry({ clips })))).toMatch(/clips\.attack/);
  });

  it('rejects lockRoot names that are not in clips', () => {
    expect(errorOf(manifest(entry({ lockRoot: ['cast'] })))).toMatch(/lockRoot.*cast/s);
  });

  it('rejects a non-integer face and a bad heightClass', () => {
    expect(errorOf(manifest(entry({ face: 1.5 })))).toMatch(/face/);
    expect(errorOf(manifest(entry({ heightClass: 'tiny' })))).toMatch(/heightClass/);
  });

  it('rejects bad types and a bad retrieved date', () => {
    expect(errorOf(manifest(entry({ title: 3 })))).toMatch(/title/);
    const src = { ...(entry().source as object), retrieved: '12/12/2026' };
    expect(errorOf(manifest(entry({ source: src })))).toMatch(/source\.retrieved/);
    expect(errorOf(manifest(entry({ usedBy: 'x' })))).toMatch(/usedBy/);
    expect(errorOf(manifest(entry({ kind: 'prop' })))).toMatch(/kind/);
  });

  it('rejects a retrieved date that is not a real calendar date', () => {
    for (const retrieved of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-02-29', '2026-04-31']) {
      const src = { ...(entry().source as object), retrieved };
      expect(errorOf(manifest(entry({ source: src })))).toMatch(/source\.retrieved/);
    }
    const leap = { ...(entry().source as object), retrieved: '2024-02-29' };
    expect(() => validateManifest(manifest(entry({ source: leap })))).not.toThrow();
  });

  it('tells clip sources apart by their exact key sets', () => {
    const extra = { idle: 'a', move: 'b', death: 'd', attack: { take: 'T', start: 1, end: 2, loop: true } };
    expect(errorOf(manifest(entry({ clips: extra })))).toMatch(/clips\.attack.*unsupported clip source/s);
    const missing = { idle: 'a', move: 'b', death: 'd', attack: { take: 'T', start: 1 } };
    expect(errorOf(manifest(entry({ clips: missing })))).toMatch(/clips\.attack/);
  });

  it('accepts fit height or max and rejects anything else', () => {
    expect(() => validateManifest(manifest(entry({ fit: 'max' })))).not.toThrow();
    expect(() => validateManifest(manifest(entry({ fit: 'height' })))).not.toThrow();
    expect(errorOf(manifest(entry({ fit: 'width' })))).toMatch(/fit/);
  });

  it('requires an https source url', () => {
    const src = { ...(entry().source as object), url: 'http://example.org/x' };
    expect(errorOf(manifest(entry({ source: src })))).toMatch(/source\.url/);
  });

  it('lists every problem in one error', () => {
    const msg = errorOf(manifest(entry({ id: 'BAD', face: 0.5, file: 'x.glb' })));
    expect(msg).toMatch(/id/);
    expect(msg).toMatch(/face/);
    expect(msg).toMatch(/file/);
  });
});

const UAL1 = {
  id: 'ual1',
  kind: 'clipLibrary',
  title: 'Universal Animation Library (Standard)',
  source: {
    url: 'https://opengameart.org/content/universal-animation-library',
    author: 'Quaternius',
    licence: 'CC0-1.0',
    licenceQuote: 'CC0 1.0 Universal (CC0 1.0) Public Domain Dedication',
    retrieved: '2026-12-11',
  },
  file: 'assets/source/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb',
  rig: { family: 'rigify', rest: 'nodes' },
};
const UAL2 = {
  ...UAL1,
  id: 'ual2',
  title: 'Universal Animation Library 2 (Standard)',
  source: { ...UAL1.source, url: 'https://opengameart.org/content/universal-animation-library-2' },
  file: 'assets/source/Universal Animation Library 2 [Standard]/Unreal-Godot/UAL2_Standard.glb',
  rig: { family: 'unreal' },
};
const retargetClips = {
  idle: { retarget: { lib: 'ual1', seq: ['Idle_Loop'] } },
  move: { retarget: { lib: 'ual1', seq: ['Walk_Loop'] } },
  attack: { retarget: { lib: 'ual1', seq: ['Sword_Attack'], mirror: true } },
  attack2: { retarget: { lib: 'ual2', seq: ['Melee_Hook', 'Melee_Hook_Rec'] } },
  death: 'Die',
};
const LEGS = { hips: 'Body', upperLegL: 'L.Thigh', lowerLegL: 'L.Shin', footL: 'L.Foot', upperLegR: 'R.Thigh', lowerLegR: 'R.Shin', footR: 'R.Foot' };

describe('validateManifest: clip libraries and retarget clips', () => {
  it('accepts both clip libraries and a unit that retargets from them', () => {
    const unit = entry({
      clips: retargetClips,
      rig: { family: 'humanik', bones: { head: 'Head_Top' }, hips: 'Root', rest: 'take0', modes: { spine: 'delta', feet: 'align' }, attach: { Gear_joint: 'upperChest' } },
    });
    const m = validateManifest(manifest(UAL1, UAL2, unit));
    expect(m.assets.map((a) => a.kind)).toEqual(['clipLibrary', 'clipLibrary', 'unit']);
  });

  it('accepts a legs-only rig given by exact bone names', () => {
    expect(() => validateManifest(manifest(UAL1, entry({ clips: retargetClips, rig: { bones: LEGS } }), UAL2))).not.toThrow();
  });

  it('rejects a retarget lib that is not a clip library', () => {
    const msg = errorOf(manifest(UAL1, entry({ clips: retargetClips, rig: { family: 'humanik' } })));
    expect(msg).toMatch(/brown-bear.*clips\.attack2.*"ual2".*clipLibrary/s);
    const unitAsLib = { ...retargetClips, attack2: { retarget: { lib: 'brown-bear', seq: ['x'] } } };
    expect(errorOf(manifest(UAL1, entry({ clips: unitAsLib, rig: { family: 'humanik' } })))).toMatch(/clips\.attack2/);
  });

  it('requires a rig on a unit with any retarget clip', () => {
    expect(errorOf(manifest(UAL1, UAL2, entry({ clips: retargetClips })))).toMatch(/brown-bear.*rig.*retarget/s);
  });

  it('requires the rig to resolve hips and both legs after preset and overrides', () => {
    const msg = errorOf(manifest(UAL1, UAL2, entry({ clips: retargetClips, rig: { bones: { hips: 'Body', upperLegL: 'L.Thigh' } } })));
    for (const c of ['lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR']) expect(msg).toMatch(new RegExp(`rig does not resolve ${c}`));
    expect(msg).not.toMatch(/upperLegL/);
    const legsWithoutHips: Record<string, string> = { ...LEGS };
    delete legsWithoutHips.hips;
    const noHips = errorOf(manifest({ ...UAL1, rig: { bones: legsWithoutHips } }));
    expect(noHips).toMatch(/ual1.*rig does not resolve hips/s);
  });

  it('rejects unknown canonical bones, an unknown family and bad rig fields', () => {
    const rig = (r: Record<string, unknown>) => entry({ clips: retargetClips, rig: r });
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'humanik', bones: { tail: 'Tail_01' } })))).toMatch(/rig\.bones\.tail/);
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'mixamo' })))).toMatch(/rig\.family/);
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'humanik', attach: { Gear: 'wing' } })))).toMatch(/rig\.attach/);
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'humanik', rest: 'tpose' })))).toMatch(/rig\.rest/);
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'humanik', modes: { tail: 'align' } })))).toMatch(/rig\.modes/);
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'humanik', modes: { arms: 'copy' } })))).toMatch(/rig\.modes\.arms/);
    expect(errorOf(manifest(UAL1, UAL2, rig({ family: 'humanik', scale: 2 })))).toMatch(/rig\.scale/);
  });

  it('rejects malformed retarget sources', () => {
    const bad = (attack: unknown) => entry({ clips: { ...retargetClips, attack }, rig: { family: 'humanik' } });
    expect(errorOf(manifest(UAL1, UAL2, bad({ retarget: { lib: 'ual1', seq: [] } })))).toMatch(/clips\.attack.*seq/s);
    expect(errorOf(manifest(UAL1, UAL2, bad({ retarget: { lib: 'ual1', seq: ['A'], mirror: 'yes' } })))).toMatch(/clips\.attack.*mirror/s);
    expect(errorOf(manifest(UAL1, UAL2, bad({ retarget: { lib: 'ual1', seq: ['A'], speed: 2 } })))).toMatch(/clips\.attack/);
    expect(errorOf(manifest(UAL1, UAL2, bad({ retarget: { lib: 'ual1', seq: ['A'] }, take: 'T' })))).toMatch(/clips\.attack.*unsupported/s);
  });

  it('checks the clip library entry itself', () => {
    expect(errorOf(manifest({ ...UAL1, rig: undefined }))).toMatch(/ual1.*rig/s);
    expect(errorOf(manifest({ ...UAL1, file: 'elsewhere/lib.glb' }))).toMatch(/ual1.*file/s);
    expect(errorOf(manifest({ ...UAL1, source: { ...UAL1.source, retrieved: '2026-12-32' } }))).toMatch(/ual1.*source\.retrieved/s);
    expect(errorOf(manifest(UAL1, { ...UAL2, id: 'ual1' }))).toMatch(/duplicate id "ual1"/);
  });
});

describe('validateManifest: synthesized clips', () => {
  const synthUnit = (clips: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    manifest(entry({ clips: { idle: 'a', move: 'b', attack: { synth: { kind: 'attack' } }, death: { synth: { kind: 'death' } }, ...clips }, ...extra }));
  const bad = (clips: Record<string, unknown>) => errorOf(synthUnit(clips));

  it('accepts attack and death specs, with and without every optional field', () => {
    expect(() => validateManifest(synthUnit({}))).not.toThrow();
    const full = {
      attack: { synth: { kind: 'attack', dur: 0.8, windup: { t: 0.2, back: 0.1, pitchDeg: -8 }, lunge: { t: 0.4, fwd: 0.3, pitchDeg: 14 } } },
      attack3: { synth: { kind: 'attack', windup: {}, lunge: { t: 0.5 } } },
      death: { synth: { kind: 'death', dur: 1, rollDeg: 180, side: 'left', flip: true, liftFrac: 0.4 } },
    };
    expect(() => validateManifest(synthUnit(full))).not.toThrow();
  });

  it('rejects lockRoot on a synth clip: lockRoot runs before synth makes it', () => {
    expect(errorOf(synthUnit({}, { lockRoot: ['death'] }))).toMatch(/lockRoot.*death.*synth/s);
    expect(() => validateManifest(synthUnit({}, { lockRoot: ['move'] }))).not.toThrow();
  });

  it('tells the synth variant apart by its exact key set', () => {
    expect(bad({ attack: { synth: { kind: 'attack' }, take: 'T' } })).toMatch(/clips\.attack.*unsupported/s);
    expect(bad({ attack: { synth: 'attack' } })).toMatch(/clips\.attack.*synth/s);
  });

  it('allows the attack kind only on attack..attack9 and the death kind only on death', () => {
    expect(bad({ cast: { synth: { kind: 'attack' } } })).toMatch(/clips\.cast.*attack/s);
    expect(bad({ attack: { synth: { kind: 'death' } } })).toMatch(/clips\.attack.*death/s);
    expect(bad({ death: { synth: { kind: 'attack' } } })).toMatch(/clips\.death.*attack/s);
    expect(() => validateManifest(synthUnit({ attack9: { synth: { kind: 'attack' } } }))).not.toThrow();
    expect(bad({ attack: { synth: { kind: 'spin' } } })).toMatch(/clips\.attack.*kind/s);
  });

  it('rejects unknown keys and out-of-range attack values', () => {
    expect(bad({ attack: { synth: { kind: 'attack', speed: 2 } } })).toMatch(/clips\.attack.*speed/s);
    expect(bad({ attack: { synth: { kind: 'attack', windup: { t: 0.1, pitch: 3 } } } })).toMatch(/clips\.attack.*windup.*pitch/s);
    expect(bad({ attack: { synth: { kind: 'attack', dur: 0 } } })).toMatch(/clips\.attack.*dur/s);
    expect(bad({ attack: { synth: { kind: 'attack', windup: { t: -0.1 } } } })).toMatch(/clips\.attack.*windup\.t/s);
    expect(bad({ attack: { synth: { kind: 'attack', lunge: { t: 0.7 } } } })).toMatch(/clips\.attack.*lunge\.t/s); // not < default dur 0.7
    // defaults count too: a short dur leaves the default windup.t 0.22 / lunge.t 0.38 outside the clip
    expect(bad({ attack: { synth: { kind: 'attack', dur: 0.3 } } })).toMatch(/clips\.attack.*lunge\.t defaults to 0\.38.*dur/s);
    expect(bad({ attack: { synth: { kind: 'attack', dur: 0.2 } } })).toMatch(/clips\.attack.*windup\.t defaults to 0\.22.*dur/s);
    expect(() => validateManifest(synthUnit({ attack: { synth: { kind: 'attack', dur: 0.3, windup: { t: 0.1 }, lunge: { t: 0.2 } } } }))).not.toThrow();
    expect(bad({ attack: { synth: { kind: 'attack', windup: { t: 0.5 }, lunge: { t: 0.3 } } } })).toMatch(/clips\.attack.*windup\.t.*lunge\.t/s);
    expect(bad({ attack: { synth: { kind: 'attack', windup: { back: 'far' } } } })).toMatch(/clips\.attack.*windup\.back/s);
  });

  it('rejects unknown keys and out-of-range death values', () => {
    expect(bad({ death: { synth: { kind: 'death', spin: 1 } } })).toMatch(/clips\.death.*spin/s);
    expect(bad({ death: { synth: { kind: 'death', rollDeg: 0 } } })).toMatch(/clips\.death.*rollDeg/s);
    expect(bad({ death: { synth: { kind: 'death', rollDeg: 181 } } })).toMatch(/clips\.death.*rollDeg/s);
    expect(bad({ death: { synth: { kind: 'death', liftFrac: 1.5 } } })).toMatch(/clips\.death.*liftFrac/s);
    expect(bad({ death: { synth: { kind: 'death', side: 'up' } } })).toMatch(/clips\.death.*side/s);
    expect(bad({ death: { synth: { kind: 'death', flip: 'yes' } } })).toMatch(/clips\.death.*flip/s);
    expect(bad({ death: { synth: { kind: 'death', dur: -1 } } })).toMatch(/clips\.death.*dur/s);
  });
});

describe('validateManifest: rig.hipsRotation', () => {
  const withRig = (rig: Record<string, unknown>, clips: Record<string, unknown> = retargetClips) => manifest(UAL1, UAL2, entry({ clips, rig }));

  it("accepts 'full' and 'none' on a unit with retarget clips", () => {
    expect(() => validateManifest(withRig({ family: 'humanik', hipsRotation: 'none' }))).not.toThrow();
    expect(() => validateManifest(withRig({ family: 'humanik', hipsRotation: 'full' }))).not.toThrow();
  });

  it('rejects other values and a rig on a clip library', () => {
    expect(errorOf(withRig({ family: 'humanik', hipsRotation: 'half' }))).toMatch(/rig\.hipsRotation/);
    expect(errorOf(manifest({ ...UAL1, rig: { ...UAL1.rig, hipsRotation: 'none' } }))).toMatch(/ual1.*rig\.hipsRotation/s);
  });

  it('is a rig field, so it needs a rig, but not retarget clips', () => {
    // a rig is optional on a unit without retarget clips; hipsRotation needs that rig, which it is then given with
    expect(() => validateManifest(withRig({ family: 'humanik', hipsRotation: 'none' }, { idle: 'a', move: 'b', attack: 'c', death: 'd' }))).not.toThrow();
  });
});

describe('validateManifest: recolour', () => {
  const rc = (over: Record<string, unknown> = {}) => ({ material: 'cloth', dark: [0.1, 0.1, 0.1], light: [0.8, 0.6, 0.4], ...over });
  const withRecolour = (recolour: unknown) => manifest(entry({ recolour }));

  it('accepts a list of material ramps with colours in 0..1', () => {
    expect(() => validateManifest(withRecolour([rc(), rc({ material: 'boots' })]))).not.toThrow();
  });

  it('rejects an empty list, a non-list, unknown keys and a missing material', () => {
    expect(errorOf(withRecolour([]))).toMatch(/recolour.*at least one/s);
    expect(errorOf(withRecolour({ material: 'x' }))).toMatch(/recolour.*array/s);
    expect(errorOf(withRecolour([rc({ tint: 1 })]))).toMatch(/recolour\[0\].*tint/s);
    expect(errorOf(withRecolour([rc({ material: '' })]))).toMatch(/recolour\[0\].*material/s);
  });

  it('accepts the hue form { material, hue, minSaturation?, shift }, a range may wrap past 360', () => {
    const hue = (over: Record<string, unknown> = {}) => ({ material: 'atlas', hue: [80, 160], shift: 120, ...over });
    expect(() => validateManifest(withRecolour([hue(), hue({ hue: [330, 30], minSaturation: 0.3, shift: -45 }), rc()]))).not.toThrow();
  });

  it('rejects a form that mixes ramp and hue keys, and bad hue values, naming the field', () => {
    expect(errorOf(withRecolour([{ material: 'a', dark: [0, 0, 0], light: [1, 1, 1], hue: [80, 160], shift: 120 }]))).toMatch(/recolour\[0\].*mixes/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80, 160], shift: 120, light: [1, 1, 1] }]))).toMatch(/recolour\[0\].*mixes/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80], shift: 120 }]))).toMatch(/recolour\[0\]\.hue.*two/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80, 400], shift: 120 }]))).toMatch(/recolour\[0\]\.hue.*360/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80, 160] }]))).toMatch(/recolour\[0\]\.shift/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80, 160], shift: 'x' }]))).toMatch(/recolour\[0\]\.shift/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80, 160], shift: 10, minSaturation: 2 }]))).toMatch(/recolour\[0\]\.minSaturation/s);
    expect(errorOf(withRecolour([{ material: 'a', hue: [80, 160], shift: 10, tint: 1 }]))).toMatch(/recolour\[0\]\.tint/s);
    expect(errorOf(withRecolour([{ hue: [80, 160], shift: 10 }]))).toMatch(/recolour\[0\]\.material/s);
  });

  it('rejects colours outside 0..1 or not three numbers', () => {
    expect(errorOf(withRecolour([rc({ dark: [0, 0, 1.5] })]))).toMatch(/recolour\[0\]\.dark.*0.*1/s);
    expect(errorOf(withRecolour([rc({ light: [0.5, 0.5] })]))).toMatch(/recolour\[0\]\.light.*three/s);
    expect(errorOf(withRecolour([rc({ light: [0.5, 'a', 0.5] })]))).toMatch(/recolour\[0\]\.light/s);
  });
});

describe('validateManifest: rider, spin, ground, lockDrift', () => {
  const rider = (over: Record<string, unknown> = {}) => ({ unit: 'driver', attach: 'Root_01', offset: [0, 0.6, -0.1], scale: 0.9, ...over });
  const driver = (over: Record<string, unknown> = {}) =>
    entry({ id: 'driver', title: 'Driver', role: 'rider', clips: { idle: 'a', death: 'd' }, ...over });
  const machine = (over: Record<string, unknown> = {}) => entry({ id: 'machine', rider: rider(), ...over });

  it('accepts a machine with a rider, lean and spin, and a rider entry with only idle and death', () => {
    const m = machine({
      rider: rider({ rotation: [0, 180, 0], lean: { bone: 'Spine', deg: 20 } }),
      spin: { node: 'Drill', axis: 'y', turns: 3 },
    });
    expect(() => validateManifest(manifest(m, driver()))).not.toThrow();
  });

  it('needs the rider to be a unit entry with role "rider" in the same manifest', () => {
    expect(errorOf(manifest(machine()))).toMatch(/machine.*rider\.unit.*"driver".*not in the manifest/s);
    expect(errorOf(manifest(machine(), driver({ role: undefined, clips: { idle: 'a', move: 'b', attack: 'c', death: 'd' } })))).toMatch(/rider\.unit.*"driver".*role/s);
    expect(errorOf(manifest(machine({ rider: rider({ unit: 'machine' }) })))).toMatch(/rider\.unit.*itself|role/s);
  });

  it('checks the rider fields', () => {
    expect(errorOf(manifest(machine({ rider: rider({ offset: [0, 1] }) }), driver()))).toMatch(/rider\.offset.*three/s);
    expect(errorOf(manifest(machine({ rider: rider({ scale: 0 }) }), driver()))).toMatch(/rider\.scale/s);
    expect(errorOf(manifest(machine({ rider: rider({ attach: '' }) }), driver()))).toMatch(/rider\.attach/s);
    expect(errorOf(manifest(machine({ rider: rider({ rotation: [0, 0] }) }), driver()))).toMatch(/rider\.rotation.*three/s);
    expect(errorOf(manifest(machine({ rider: rider({ lean: { bone: 'S' } }) }), driver()))).toMatch(/rider\.lean\.deg/s);
    expect(errorOf(manifest(machine({ rider: rider({ lean: { deg: 5 } }) }), driver()))).toMatch(/rider\.lean\.bone/s);
    expect(errorOf(manifest(machine({ rider: rider({ pose: 1 }) }), driver()))).toMatch(/rider\.pose/s);
  });

  it('checks spin', () => {
    expect(errorOf(manifest(entry({ spin: { node: 'Drill', axis: 'w', turns: 1 } })))).toMatch(/spin\.axis/s);
    expect(errorOf(manifest(entry({ spin: { node: '', axis: 'y', turns: 1 } })))).toMatch(/spin\.node/s);
    expect(errorOf(manifest(entry({ spin: { node: 'D', axis: 'y', turns: 0 } })))).toMatch(/spin\.turns/s);
  });

  it('lets a rider entry skip move and attack but not idle or death, and keeps it plain', () => {
    expect(errorOf(manifest(driver({ clips: { idle: 'a' } })))).toMatch(/clips\.death.*required/s);
    expect(errorOf(manifest(driver({ clips: { death: 'a' } })))).toMatch(/clips\.idle.*required/s);
    expect(errorOf(manifest(driver({ clips: { idle: 'a', death: { synth: { kind: 'death' } } } })))).toMatch(/clips\.death.*synth.*rider/s);
    for (const extra of [{ rider: rider() }, { spin: { node: 'a', axis: 'x', turns: 1 } }, { ground: ['idle'] }, { lockDrift: ['death'] }, { face: 90 }, { fit: 'max' }, { settle: ['death'] }, { recentre: ['death'] }, { groundIgnore: ['Axe'] }]) {
      expect(errorOf(manifest(driver(extra), machine()))).toMatch(/driver.*not allowed on a rider/s);
    }
  });

  it('rejects an unknown role', () => {
    expect(errorOf(manifest(entry({ role: 'boss' })))).toMatch(/role/);
  });

  it('checks ground and lockDrift name clips of the unit; ground may be empty', () => {
    expect(() => validateManifest(manifest(entry({ ground: [], lockDrift: ['attack'] })))).not.toThrow();
    expect(errorOf(manifest(entry({ ground: ['cast'] })))).toMatch(/ground.*"cast".*not in clips/s);
    expect(errorOf(manifest(entry({ lockDrift: 'death' })))).toMatch(/lockDrift.*array/s);
    expect(errorOf(manifest(entry({ lockDrift: ['dance'] })))).toMatch(/lockDrift.*"dance"/s);
  });
});

describe('validateManifest: settle, recentre, groundIgnore', () => {
  it('accepts clip lists for settle (may be empty) and recentre, and a list of names for groundIgnore', () => {
    expect(() => validateManifest(manifest(entry({ settle: [], recentre: ['death'], groundIgnore: ['Axe', 'Grip'] })))).not.toThrow();
    expect(() => validateManifest(manifest(entry({ settle: ['death', 'attack'], recentre: [] })))).not.toThrow();
  });

  it('rejects settle and recentre that are not lists of the unit\'s clips, naming the field', () => {
    expect(errorOf(manifest(entry({ settle: 'death' })))).toMatch(/brown-bear.*settle.*array/s);
    expect(errorOf(manifest(entry({ settle: ['cast'] })))).toMatch(/settle.*"cast".*not in clips/s);
    expect(errorOf(manifest(entry({ recentre: [1] })))).toMatch(/recentre.*array/s);
    expect(errorOf(manifest(entry({ recentre: ['dance'] })))).toMatch(/recentre.*"dance"/s);
  });

  it('rejects a groundIgnore that is not a list of non-empty names', () => {
    expect(errorOf(manifest(entry({ groundIgnore: 'Axe' })))).toMatch(/groundIgnore.*array/s);
    expect(errorOf(manifest(entry({ groundIgnore: ['Axe', ''] })))).toMatch(/groundIgnore.*non-empty/s);
    expect(errorOf(manifest(entry({ groundIgnore: [3] })))).toMatch(/groundIgnore/s);
  });
});
