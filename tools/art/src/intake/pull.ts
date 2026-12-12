import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Fetches origin/art-inbox and replaces <root>/.art-inbox with its contents unless the commit last extracted (.art-inbox/.commit) is still current. Returns <root>/.art-inbox/uploads. */
export function pullInbox(repoRoot: string): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repoRoot, stdio: 'pipe' });
  git('fetch', 'origin', '+refs/heads/art-inbox:refs/remotes/origin/art-inbox');
  const target = join(repoRoot, '.art-inbox');
  const commit = git('rev-parse', 'origin/art-inbox').toString().trim();
  const stamp = join(target, '.commit');
  if (existsSync(join(target, 'uploads')) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === commit) return join(target, 'uploads');
  const tmp = mkdtempSync(join(tmpdir(), 'art-inbox-'));
  try {
    const tar = join(tmp, 'inbox.tar');
    const staged = join(tmp, 'staged');
    mkdirSync(staged);
    git('archive', '--format=tar', '-o', tar, 'origin/art-inbox');
    execFileSync('tar', ['-xf', tar, '-C', staged], { stdio: 'pipe' });
    mkdirSync(join(staged, 'uploads'), { recursive: true });
    rmSync(target, { recursive: true, force: true });
    cpSync(staged, target, { recursive: true });
    writeFileSync(stamp, `${commit}\n`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return join(target, 'uploads');
}
