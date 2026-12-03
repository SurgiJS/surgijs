import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const pkg = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));

/** esbuild plugin: `.tsx` through the compiler sources. */
export function workspace() {
  return {
    name: 'surgijs-workspace',
    setup(b) {
      b.onLoad({ filter: /\.[jt]sx$/ }, async (args) => {
        const { compile } = await import(`${root}packages/compiler/src/index.ts`);
        const source = await readFile(args.path, 'utf8');
        const { code } = compile(source, { filename: args.path, sourceMap: false, ...(args.path.endsWith('.react.tsx') && { dialect: 'react' }) });
        return { contents: code, loader: args.path.endsWith('.tsx') ? 'ts' : 'js', resolveDir: args.path.replace(/[\\/][^\\/]*$/, '') };
      });
    },
  };
}

/**
 * Bundles `contents` (an ES module) minified for the browser and reports its sizes.
 * Paths in `contents` resolve from this package; `@surgijs/*` resolve to workspace sources
 * through the `@surgijs/source` export condition.
 */
export async function bundle(contents) {
  const result = await build({
    stdin: { contents, resolveDir: pkg, loader: 'ts', sourcefile: 'entry.ts' },
    conditions: ['@surgijs/source'],
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    treeShaking: true,
    legalComments: 'none',
    plugins: [workspace()],
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  const buf = Buffer.from(code);
  return {
    code,
    min: buf.length,
    gzip: gzipSync(buf, { level: 9 }).length,
    brotli: brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  };
}

/** Size budgets, min+gzip bytes. */
export const CASES = [
  { name: 'full runtime (export *)', entry: "export * from '@surgijs/core'; export * from '@surgijs/core/internal';", limit: 8158 },
  {
    name: 'useState only',
    entry: "import { useState } from '@surgijs/core'; const [n, setN] = useState(0); setN(1); console.log(n());",
    limit: 720,
  },
  {
    name: 'React dialect counter (hooks, compiled)',
    entry: "export * from './test/fixtures/hooks.react.tsx';",
    limit: 3609,
  },
  { name: 'counter app (compiled)', entry: "export * from '../../apps/playground/src/counter.tsx';", limit: 4378 },
  { name: 'dropdown app (compiled)', entry: "export * from '../../apps/playground/src/dropdown.tsx';", limit: 6310 },
  { name: 'router (export *)', entry: "export * from '../router/src/index.ts';", limit: 8627 },
  {
    name: 'router + core adapter',
    entry: "export * from '../router/src/index.ts'; export * from '../router/src/core.ts';",
    limit: 11323,
  },
];
