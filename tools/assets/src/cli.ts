// Asset pipeline CLI. Usage: pnpm assets check | build <id> | build --all
import { resolve } from 'node:path';
import { runCli } from './run.js';

const root = resolve(import.meta.dirname, '..', '..', '..');
process.exitCode = await runCli(process.argv.slice(2), {
  root,
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
});
