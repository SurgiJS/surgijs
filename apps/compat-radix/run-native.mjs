// Runs Radix tests on Radix sources compiled with `dialect: 'react'` straight onto @surgijs/core, with no
// React-compatible runtime in between. Extra arguments go to vitest.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { radixDir, setup, writeNativeConfig } from './setup.mjs';

if (!existsSync(join(radixDir, 'node_modules'))) setup();
else writeNativeConfig();
try {
  execFileSync('pnpm', ['exec', 'vitest', 'run', '--config', 'vitest.native.config.mts', ...process.argv.slice(2)], {
    cwd: radixDir,
    stdio: 'inherit',
  });
} catch {
  process.exitCode = 1;
}
