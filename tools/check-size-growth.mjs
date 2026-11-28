#!/usr/bin/env node
// Fails when a size budget in packages/surgijs/scripts/bundle.mjs grows by more than 1% against the base
// branch and the pull request description has no `Size growth:` line that gives the reason.
//
//   BASE_REF=origin/main PR_BODY="..." node tools/check-size-growth.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = 'packages/surgijs/scripts/bundle.mjs';
const MAX_GROWTH = 0.01;
const root = resolve(fileURLToPath(import.meta.url), '../..');

export function limits(source) {
  const out = new Map();
  for (const m of source.matchAll(/name:\s*'([^']+)',\s*entry:[\s\S]*?limit:\s*(\d+)/g)) out.set(m[1], Number(m[2]));
  return out;
}

export function grown(base, head) {
  const rows = [];
  for (const [name, limit] of head) {
    const before = base.get(name);
    if (before !== undefined && limit > before * (1 + MAX_GROWTH)) rows.push({ name, before, limit });
  }
  return rows;
}

export const hasReason = (body) => /^\s*Size growth:[ \t]*\S/m.test(body.replace(/<!--[\s\S]*?-->/g, ''));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baseRef = process.env.BASE_REF ?? 'origin/main';
  const base = limits(execFileSync('git', ['show', `${baseRef}:${FILE}`], { cwd: root, encoding: 'utf8' }));
  const head = limits(readFileSync(resolve(root, FILE), 'utf8'));
  if (!base.size || !head.size) {
    console.error(`No size budgets found in ${FILE}; the check cannot tell whether they grew.`);
    process.exit(1);
  }
  const rows = grown(base, head);
  if (rows.length && !hasReason(process.env.PR_BODY ?? '')) {
    for (const r of rows) console.error(`${r.name}: limit ${r.before} -> ${r.limit} (+${(((r.limit - r.before) / r.before) * 100).toFixed(1)}%)`);
    console.error('\nA budget grew by more than 1%. Add a line "Size growth: <reason>" to the pull request description.');
    process.exit(1);
  }
}
