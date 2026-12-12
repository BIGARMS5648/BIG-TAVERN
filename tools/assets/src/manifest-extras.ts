// Validation of the manifest fields that combine, recolour and ground a unit: recolour, rider, spin,
// ground, groundIgnore, settle, recentre and lockDrift. The types live in manifest.ts; this file
// only checks parsed JSON.
import type { Err } from './manifest.js';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isFinite_ = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function checkKeys(o: Record<string, unknown>, allowed: readonly string[], field: string, err: Err): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) err(`${field}.${k}`, 'is not a field of it');
}

function isTriple(v: unknown, ok: (n: number) => boolean): boolean {
  return Array.isArray(v) && v.length === 3 && v.every((n) => isFinite_(n) && ok(n));
}

const RAMP_KEYS = ['dark', 'light'] as const;
const HUE_KEYS = ['hue', 'minSaturation', 'shift'] as const;

/**
 * `recolour`: a non-empty list whose entries are either the ramp form { material, dark, light }
 * (colours in 0..1) or the hue form { material, hue, minSaturation?, shift }, told apart by their
 * keys; an entry with keys of both forms is rejected.
 */
export function validateRecolour(value: unknown, err: Err): void {
  if (!Array.isArray(value)) {
    err('recolour', 'must be an array of { material, dark, light } or { material, hue, shift }');
    return;
  }
  if (value.length === 0) err('recolour', 'needs at least one entry');
  value.forEach((raw, i) => {
    const at = `recolour[${i}]`;
    if (!isRecord(raw)) {
      err(at, 'must be an object { material, dark, light } or { material, hue, shift }');
      return;
    }
    const hue = HUE_KEYS.some((k) => k in raw);
    if (hue && RAMP_KEYS.some((k) => k in raw)) {
      err(at, `mixes the ramp keys (${RAMP_KEYS.join(', ')}) with the hue keys (${HUE_KEYS.join(', ')}); use one form`);
      return;
    }
    checkKeys(raw, ['material', ...(hue ? HUE_KEYS : RAMP_KEYS)], at, err);
    if (!isNonEmpty(raw.material)) err(`${at}.material`, 'must be a non-empty material name pattern');
    if (hue) {
      if (!Array.isArray(raw.hue) || raw.hue.length !== 2 || !raw.hue.every(isFinite_)) err(`${at}.hue`, 'must be two numbers [from, to] in degrees');
      else if (!raw.hue.every((n) => n >= 0 && n <= 360)) err(`${at}.hue`, 'must be two numbers from 0 to 360 (from > to wraps past 360)');
      if (!isFinite_(raw.shift)) err(`${at}.shift`, 'must be a number of degrees');
      if (raw.minSaturation !== undefined && !(isFinite_(raw.minSaturation) && raw.minSaturation >= 0 && raw.minSaturation <= 1)) {
        err(`${at}.minSaturation`, 'must be a number from 0 to 1');
      }
      return;
    }
    for (const key of RAMP_KEYS) {
      const v = raw[key];
      if (!Array.isArray(v) || v.length !== 3) err(`${at}.${key}`, 'must be three numbers [r, g, b]');
      else if (!isTriple(v, (n) => n >= 0 && n <= 1)) err(`${at}.${key}`, 'must be three numbers from 0 to 1');
    }
  });
}

/** `rider` on a machine. The rider unit's id is returned for the cross-entry check (undefined when unusable). */
export function validateRider(value: unknown, err: Err): string | undefined {
  if (!isRecord(value)) {
    err('rider', 'must be an object { unit, attach, offset, scale }');
    return undefined;
  }
  checkKeys(value, ['unit', 'attach', 'offset', 'rotation', 'scale', 'lean'], 'rider', err);
  if (!isNonEmpty(value.unit)) err('rider.unit', 'must be the id of a rider entry');
  if (!isNonEmpty(value.attach)) err('rider.attach', 'must be a node name of the machine');
  if (!isTriple(value.offset, () => true)) err('rider.offset', 'must be three numbers [x, y, z]');
  if (value.rotation !== undefined && !isTriple(value.rotation, () => true)) err('rider.rotation', 'must be three numbers [x, y, z] in degrees');
  if (!isFinite_(value.scale) || !(value.scale > 0)) err('rider.scale', 'must be a number > 0');
  if (value.lean !== undefined) {
    if (!isRecord(value.lean)) err('rider.lean', 'must be an object { bone, deg }');
    else {
      checkKeys(value.lean, ['bone', 'deg'], 'rider.lean', err);
      if (!isNonEmpty(value.lean.bone)) err('rider.lean.bone', 'must be a bone name of the rider');
      if (!isFinite_(value.lean.deg)) err('rider.lean.deg', 'must be a number of degrees');
    }
  }
  return isNonEmpty(value.unit) ? value.unit : undefined;
}

/** `spin`: a machine part that turns during the attack. */
export function validateSpin(value: unknown, err: Err): void {
  if (!isRecord(value)) {
    err('spin', 'must be an object { node, axis, turns }');
    return;
  }
  checkKeys(value, ['node', 'axis', 'turns'], 'spin', err);
  if (!isNonEmpty(value.node)) err('spin.node', 'must be a node name of the machine');
  if (value.axis !== 'x' && value.axis !== 'y' && value.axis !== 'z') err('spin.axis', 'must be "x", "y" or "z"');
  if (!isFinite_(value.turns) || value.turns === 0) err('spin.turns', 'must be a non-zero number of full turns');
}

/** `groundIgnore`: a list of non-empty node or mesh names (whether they exist is checked by the build). */
export function validateNameList(value: unknown, field: string, err: Err): void {
  if (!Array.isArray(value)) {
    err(field, 'must be an array of node or mesh names');
    return;
  }
  value.forEach((name, i) => {
    if (!isNonEmpty(name)) err(`${field}[${i}]`, 'must be a non-empty node or mesh name');
  });
}

/** `ground` / `settle` / `recentre` / `lockDrift`: a list of clip names that exist in `clips` (the list may be empty). */
export function validateClipList(value: unknown, field: string, clipNames: readonly string[], err: Err): void {
  if (!Array.isArray(value) || !value.every((x) => typeof x === 'string')) {
    err(field, 'must be an array of clip names');
    return;
  }
  for (const name of value as string[]) if (!clipNames.includes(name)) err(field, `names "${name}", which is not in clips`);
}
