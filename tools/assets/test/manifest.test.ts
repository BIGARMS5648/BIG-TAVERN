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
