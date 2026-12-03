// Builds @surgijs/compat and runs the Radix unit tests with the SurgiJS compiler. Extra arguments
// go to vitest, e.g. `pnpm test packages/react/dialog`.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { radixDir, setup } from './setup.mjs';

if (!existsSync(join(radixDir, 'vitest.surgi.config.mts'))) setup();
execFileSync('pnpm', ['--filter', '@surgijs/compat', 'build'], { stdio: 'inherit' });
try {
  execFileSync('pnpm', ['exec', 'vitest', 'run', '--config', 'vitest.surgi.config.mts', ...process.argv.slice(2)], {
    cwd: radixDir,
    stdio: 'inherit',
  });
} catch {
  process.exitCode = 1;
}
