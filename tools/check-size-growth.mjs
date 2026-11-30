#!/usr/bin/env node
// Fails when a size budget in packages/surgijs/scripts/bundle.mjs grows by more than 1% against the base
// branch, or when a base budget disappears (renamed or removed), and the pull request description has no
// `Size growth:` line that gives the reason.
//
//   BASE_REF=origin/main PR_BODY="..." node tools/check-size-growth.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = 'packages/surgijs/scripts/bundle.mjs';
const MAX_GROWTH = 0.01;
const root = resolve(fileURLToPath(import.meta.url), '../..');
const CASE = /name:\s*(['"])(.+?)\1\s*,\s*entry:\s*("[^"]*"|'[^']*')\s*,\s*limit:\s*([\d_]+)\s*[,}]/g;

/** Budgets by name. A case that does not parse fails the check instead of being skipped. */
export function limits(source) {
  const out = new Map();
  for (const m of source.matchAll(CASE)) {
    if (out.has(m[2])) throw new Error(`budget "${m[2]}" is declared twice`);
    out.set(m[2], Number(m[4].replaceAll('_', '')));
  }
  const declared = (source.match(/\bentry:/g) ?? []).length;
  if (declared !== out.size) throw new Error(`${declared} budget entries in ${FILE}, ${out.size} parsed`);
  return out;
}

/** Budgets that grew past the allowed share, plus base budgets missing from `head` (renamed or removed). */
export function grown(base, head) {
  const rows = [];
  for (const [name, before] of base) {
    const limit = head.get(name);
    if (limit === undefined) rows.push({ name, before, limit: null });
    else if (limit > before * (1 + MAX_GROWTH)) rows.push({ name, before, limit });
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
    for (const r of rows)
      console.error(
        r.limit === null
          ? `${r.name}: budget ${r.before} is missing from ${FILE} (removed or renamed)`
          : `${r.name}: limit ${r.before} -> ${r.limit} (+${(((r.limit - r.before) / r.before) * 100).toFixed(1)}%)`,
      );
    console.error('\nA budget grew by more than 1%, or was removed or renamed. Add a line "Size growth: <reason>" to the pull request description.');
    process.exit(1);
  }
}
