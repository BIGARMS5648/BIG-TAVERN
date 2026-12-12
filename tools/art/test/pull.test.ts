import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { pullInbox } from '../src/intake/pull';

const tmp = mkdtempSync(join(tmpdir(), 'art-pull-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' });

describe('pullInbox', () => {
  it('extracts origin/art-inbox uploads into .art-inbox and replaces earlier content', () => {
    const origin = join(tmp, 'origin.git');
    const work = join(tmp, 'work');
    const clone = join(tmp, 'clone');
    git(tmp, 'init', '--bare', origin);
    git(tmp, 'init', work);
    git(work, 'checkout', '-b', 'art-inbox');
    mkdirSync(join(work, 'uploads'));
    writeFileSync(join(work, 'uploads', 'a.png'), 'x');
    writeFileSync(join(work, 'uploads', 'ChatGPT Image 2026년 12월 12일 오후 03_12_45.png'), 'y');
    git(work, 'add', '.');
    git(work, 'commit', '-m', 'one');
    git(work, 'push', origin, 'art-inbox');
    git(tmp, 'clone', origin, clone);

    mkdirSync(join(clone, '.art-inbox'), { recursive: true });
    writeFileSync(join(clone, '.art-inbox', 'stale.txt'), 'old');

    const dir = pullInbox(clone);
    expect(dir).toBe(join(clone, '.art-inbox', 'uploads'));
    expect(existsSync(join(dir, 'a.png'))).toBe(true);
    expect(existsSync(join(dir, 'ChatGPT Image 2026년 12월 12일 오후 03_12_45.png'))).toBe(true);
    expect(existsSync(join(clone, '.art-inbox', 'stale.txt'))).toBe(false);
  });

  it('leaves the existing .art-inbox alone when the branch cannot be fetched', () => {
    const origin = join(tmp, 'origin2.git');
    const work = join(tmp, 'work2');
    const clone = join(tmp, 'clone2');
    git(tmp, 'init', '--bare', origin);
    git(tmp, 'init', work);
    writeFileSync(join(work, 'f.txt'), 'x');
    git(work, 'add', '.');
    git(work, 'commit', '-m', 'one');
    git(work, 'push', origin, 'HEAD:main');
    git(tmp, 'clone', origin, clone);
    mkdirSync(join(clone, '.art-inbox'), { recursive: true });
    writeFileSync(join(clone, '.art-inbox', 'keep.txt'), 'kept');
    expect(() => pullInbox(clone)).toThrow();
    expect(existsSync(join(clone, '.art-inbox', 'keep.txt'))).toBe(true);
  });

  it('skips the extraction while origin/art-inbox is at the commit last extracted (M-e)', () => {
    const origin = join(tmp, 'origin3.git');
    const work = join(tmp, 'work3');
    const clone = join(tmp, 'clone3');
    git(tmp, 'init', '--bare', origin);
    git(tmp, 'init', work);
    git(work, 'checkout', '-b', 'art-inbox');
    mkdirSync(join(work, 'uploads'));
    writeFileSync(join(work, 'uploads', 'a.png'), 'x');
    git(work, 'add', '.');
    git(work, 'commit', '-m', 'one');
    git(work, 'push', origin, 'art-inbox');
    git(tmp, 'clone', origin, clone);

    const dir = pullInbox(clone);
    writeFileSync(join(clone, '.art-inbox', 'marker.txt'), 'm');
    pullInbox(clone);
    expect(existsSync(join(clone, '.art-inbox', 'marker.txt'))).toBe(true);

    writeFileSync(join(work, 'uploads', 'b.png'), 'y');
    git(work, 'add', '.');
    git(work, 'commit', '-m', 'two');
    git(work, 'push', origin, 'art-inbox');
    pullInbox(clone);
    expect(existsSync(join(clone, '.art-inbox', 'marker.txt'))).toBe(false);
    expect(existsSync(join(dir, 'b.png'))).toBe(true);
  });
});
