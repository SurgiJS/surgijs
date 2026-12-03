// Clones Radix Primitives at a pinned commit, points its `react` and `react-dom` at the shims in
// `./shims` (which re-export @surgijs/compat) and installs it. Radix sources stay untouched: the
// only edits are the pnpm overrides and an added vitest config.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RADIX_REPO = 'https://github.com/radix-ui/primitives.git';
export const RADIX_COMMIT = 'eb3a2b7091293e27df8f9ba906632d8daa3d81a3';

const here = dirname(fileURLToPath(import.meta.url));
export const radixDir = resolve(process.env.RADIX_DIR ?? join(here, '.radix'));

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

export function setup() {
  if (!existsSync(join(radixDir, '.git'))) {
    run('git', ['clone', '--filter=blob:none', '--no-checkout', RADIX_REPO, radixDir]);
  }
  run('git', ['-C', radixDir, 'checkout', '--quiet', '--force', RADIX_COMMIT]);

  const workspace = join(radixDir, 'pnpm-workspace.yaml');
  const yaml = readFileSync(workspace, 'utf8')
    .replace(/^(\s+)react: .*$/m, `$1react: link:${join(here, 'shims/react')}`)
    .replace(/^(\s+)react-dom: .*$/m, `$1react-dom: link:${join(here, 'shims/react-dom')}`);
  writeFileSync(workspace, yaml);

  writeFileSync(join(radixDir, 'vitest.surgi.config.mts'), vitestConfig(join(here, '../../packages/compiler/src/vite.ts')));
  writeNativeConfig();
  run('pnpm', ['install', '--no-frozen-lockfile', '--config.confirmModulesPurge=false'], radixDir);
}

/** Config for the native run: Radix sources compiled with `dialect: 'react'` onto @surgijs/core. */
export function writeNativeConfig() {
  writeFileSync(
    join(radixDir, 'vitest.native.config.mts'),
    nativeConfig({
      compiler: join(here, '../../packages/compiler/src/vite.ts'),
      workspace: join(here, '../../tools/vite-workspace.ts'),
      native: join(here, 'native'),
    }),
  );
}

function nativeConfig({ compiler, workspace, native }) {
  return `import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import surgi from ${JSON.stringify(compiler)};
import { workspaceSources } from ${JSON.stringify(workspace)};

const native = ${JSON.stringify(native)};
const core = ${JSON.stringify(join(here, '../../packages/surgijs/src'))};

export default defineConfig({
  plugins: [surgi({ dialect: 'react', include: (id) => /\\.[jt]sx?$/.test(id) && !id.includes('/node_modules/') && id.startsWith(process.cwd() + '/') })],
  resolve: {
    conditions: workspaceSources.resolve.conditions,
    alias: [
      { find: /^@surgijs\\/core\\/internal$/, replacement: join(core, 'internal.ts') },
      { find: /^@surgijs\\/core$/, replacement: join(core, 'index.ts') },
      { find: /^@radix-ui\\/react-slot$/, replacement: join(native, 'slot.ts') },
      { find: /^@surgijs\\/core\\/react$/, replacement: join(core, 'react.ts') },
      { find: /^@surgijs\\/core\\/react-dom$/, replacement: join(core, 'react-dom.ts') },
      { find: /^react-dom$/, replacement: join(core, 'react-dom.ts') },
      { find: /^@testing-library\\/react$/, replacement: join(native, 'testing-library.ts') },
      { find: /^@testing-library\\/dom$/, replacement: join(process.cwd(), 'node_modules/@testing-library/dom') },
    ],
  },
  ssr: workspaceSources.ssr,
  server: { fs: { strict: false } },
  test: {
    name: 'native',
    setupFiles: ['./scripts/setup-tests.ts'],
    environment: 'jsdom',
    include: [process.env.NATIVE_ALL ? 'packages/react/*/src/**/*.test.tsx' : 'packages/react/{accessible-icon,announce,aspect-ratio,collapsible,label,portal,presence,progress,separator,switch,toggle,use-controllable-state,visually-hidden}/src/**/*.test.tsx'],
  },
});
`;
}

/** Radix's own `unit` and `rsc` projects, with every `.tsx` file compiled by @surgijs/compiler. */
function vitestConfig(compiler) {
  return `import { configDefaults, defineConfig } from 'vitest/config';
import surgi from ${JSON.stringify(compiler)};
import { rscClientBoundaryStub } from './scripts/rsc-client-boundary-stub.mts';

const RSC_TEST_GLOB = '**/*.rsc.test.?(c|m)[jt]s?(x)';
const SERVER_CONDITIONS = ['react-server', 'module', 'node', 'import', 'default'];

const compile = () =>
  surgi({
    target: 'react',
    moduleName: 'react',
    templates: true,
    include: (id) => /\\.[jt]sx$/.test(id) && !id.includes('/node_modules/'),
  });

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [compile()],
        test: {
          name: 'unit',
          setupFiles: ['./scripts/setup-tests.ts'],
          environment: 'jsdom',
          include: ['**/*.test.?(c|m)[jt]s?(x)'],
          exclude: [...configDefaults.exclude, RSC_TEST_GLOB],
          retry: 1,
          server: {
            deps: {
              // One runtime instance for the compiled sources and for CommonJS dependencies such
              // as @testing-library/react, which load it through Node.
              external: [/compat-radix\\/shims\\//, /packages\\/compat\\/dist\\//],
            },
          },
        },
      },
      {
        plugins: [compile(), rscClientBoundaryStub()],
        resolve: { conditions: SERVER_CONDITIONS },
        ssr: { resolve: { conditions: SERVER_CONDITIONS } },
        test: {
          name: 'rsc',
          environment: 'node',
          include: [RSC_TEST_GLOB],
          server: { deps: { inline: [/^react$/, /^react-dom$/, /^react\\//, /^react-dom\\//] } },
        },
      },
    ],
  },
});
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) setup();
