// Runs the Radix tests of each package natively, one process per package with a timeout, and prints how many pass.
// `node status-native.mjs [package...]`; the errors that fail most tests are listed at the end.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { radixDir, setup, writeNativeConfig } from './setup.mjs';

if (!existsSync(join(radixDir, 'node_modules'))) setup();
else writeNativeConfig();

const root = join(radixDir, 'packages/react');
const names = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(root);
const out = mkdtempSync(join(tmpdir(), 'native-status-'));
const errors = new Map();
let passed = 0;
let total = 0;
for (const name of names) {
  const file = join(out, `${name}.json`);
  let hung = false;
  try {
    execFileSync('pnpm', ['exec', 'vitest', 'run', '--config', 'vitest.native.config.mts', `packages/react/${name}/src`, '--reporter=json', `--outputFile=${file}`], { cwd: radixDir, stdio: 'ignore', timeout: 60_000, env: { ...process.env, NATIVE_ALL: '1' } });
  } catch (err) {
    hung = err.code === 'ETIMEDOUT' || err.signal !== null;
  }
  if (!existsSync(file)) {
    if (hung) console.log(`${name}\thang`);
    continue;
  }
  const results = JSON.parse(readFileSync(file, 'utf8')).testResults;
  let p = 0;
  let t = 0;
  for (const r of results) {
    if (!r.assertionResults.length && r.message) errors.set(`suite: ${r.message.split('\n')[0].slice(0, 110)}`, (errors.get(r.message) ?? 0) + 1);
    for (const a of r.assertionResults) {
      t++;
      if (a.status === 'passed') p++;
      else if (a.status === 'failed') {
        const m = (a.failureMessages[0] ?? '').split('\n')[0].slice(0, 110);
        errors.set(m, (errors.get(m) ?? 0) + 1);
      }
    }
  }
  if (!t && !hung) continue;
  passed += p;
  total += t;
  console.log(`${name}\t${p}/${t}${hung ? '\thang' : ''}`);
}
console.log(`\ntotal\t${passed}/${total}\n`);
for (const [m, c] of [...errors].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`${c}\t${m}`);
rmSync(out, { recursive: true, force: true });
