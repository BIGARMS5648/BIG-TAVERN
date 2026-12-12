import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Fetches origin/art-inbox and replaces <root>/.art-inbox with its contents. Returns <root>/.art-inbox/uploads. */
export function pullInbox(repoRoot: string): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repoRoot, stdio: 'pipe' });
  git('fetch', 'origin', '+refs/heads/art-inbox:refs/remotes/origin/art-inbox');
  const target = join(repoRoot, '.art-inbox');
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'art-inbox-'));
  try {
    const tar = join(tmp, 'inbox.tar');
    git('archive', '--format=tar', '-o', tar, 'origin/art-inbox');
    execFileSync('tar', ['-xf', tar, '-C', target], { stdio: 'pipe' });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const uploads = join(target, 'uploads');
  mkdirSync(uploads, { recursive: true });
  return uploads;
}
