import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../src/run.js';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'assets-cli-'));
  mkdirSync(join(root, 'assets/source'), { recursive: true });
  copyFileSync(`${FIX}sample.glb`, join(root, 'assets/source/sample.glb'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function manifest(assets: unknown[]): void {
  writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify({ version: 1, assets }));
}

const sampleEntry = {
  id: 'sample',
  kind: 'unit',
  title: 'Sample',
  source: { url: 'https://example.org/sample', author: 'Test', licence: 'CC0-1.0', licenceQuote: 'CC0', retrieved: '2026-12-12' },
  file: 'assets/source/sample.glb',
  heightClass: 'small',
  hide: ['display_base'],
  clips: { idle: 'Run', move: 'Run', attack: 'Take 001', death: 'Take 001' },
  usedBy: [],
};

async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await runCli(argv, { root, stdout: (s) => (out += s), stderr: (s) => (err += s) });
  return { code, out, err };
}

describe('runCli', () => {
  it('check passes on the empty manifest', async () => {
    manifest([]);
    const r = await run(['check']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/0 asset/);
  });

  it('check exits 1 and lists every problem', async () => {
    manifest([{ ...sampleEntry, id: 'Bad Id', face: 1.5 }]);
    const r = await run(['check']);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/id/);
    expect(r.err).toMatch(/face/);
  });

  it('check exits 1 when the manifest is missing', async () => {
    const r = await run(['check']);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/manifest/);
  });

  it('build <id> builds one unit and prints one line', async () => {
    manifest([sampleEntry]);
    const r = await run(['build', 'sample']);
    expect(r.code).toBe(0);
    expect(r.out.trim().split('\n')).toHaveLength(1);
    expect(r.out).toMatch(/sample: \d+ tris, \d+ bytes, clips attack, death, idle, move/);
    expect(existsSync(join(root, 'assets/units/sample.glb'))).toBe(true);
  });

  it('ignores a bare -- in argv', async () => {
    manifest([sampleEntry]);
    expect((await run(['--', 'build', '--all'])).code).toBe(0);
    expect(existsSync(join(root, 'assets/units/sample.glb'))).toBe(true);
  });

  it('build --all exits 1 if any build fails but still builds the others', async () => {
    manifest([sampleEntry, { ...sampleEntry, id: 'ghost', file: 'assets/source/ghost.glb' }]);
    const r = await run(['build', '--all']);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/ghost/);
    expect(existsSync(join(root, 'assets/units/sample.glb'))).toBe(true);
  });

  it('build of an unknown id exits 1', async () => {
    manifest([sampleEntry]);
    const r = await run(['build', 'nope']);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/nope/);
  });

  it('refuses to build from an invalid manifest', async () => {
    manifest([{ ...sampleEntry, file: 'x.glb' }]);
    expect((await run(['build', '--all'])).code).toBe(1);
  });

  it('prints usage on an unknown command and on no command', async () => {
    const a = await run(['frobnicate']);
    expect(a.code).toBe(1);
    expect(a.err).toMatch(/usage/);
    expect((await run([])).code).toBe(1);
    expect((await run(['build'])).code).toBe(1);
  });
});
