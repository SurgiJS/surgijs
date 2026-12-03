#!/usr/bin/env node
/**
 * `pnpm --filter @surgijs/compat-radix bench [--hooks] [--rows N] [--runs N] [--rounds N]`: builds bench/app.tsx with Radix
 * Primitives twice, minified for production: React 19 with the standard automatic JSX transform, and
 * @surgijs/compat with @surgijs/compiler (`target: 'react'`, templates on). Each bundle runs in
 * headless Chrome; the table lists median milliseconds per operation.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { radixDir, setup } from '../setup.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const compat = join(here, '../../../packages/compat/src');
const require = createRequire(import.meta.url);
const CHROME = process.env.CHROME_PATH || '/usr/local/bin/google-chrome';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(args[i + 1]);
};
const hooks = args.includes('--hooks');
const profiling = args.includes('--profile');
const rows = option('rows', 200);
const runs = option('runs', 15);
const rounds = option('rounds', 4);

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const core = join(here, '../../../packages/surgijs/src');
const native = join(here, '../native');

/** `react` is `@surgijs/core/react`; the compiler's React dialect does the rest. */
const nativeRuntime = () => ({
  name: 'native-runtime',
  setup(b) {
    const files = {
      react: join(core, 'react.ts'),
      'react-dom': join(core, 'react-dom.ts'),
      '@surgijs/core/react-dom': join(core, 'react-dom.ts'),
      'react-dom/client': join(native, 'react-dom-client.ts'),
      '@radix-ui/react-slot': join(native, 'slot.ts'),
      '@surgijs/core': join(core, 'index.ts'),
      '@surgijs/core/internal': join(core, 'internal.ts'),
      '@surgijs/core/react': join(core, 'react.ts'),
    };
    b.onResolve({ filter: /^(react(-dom)?(\/client)?|@radix-ui\/react-slot|@surgijs\/core(\/internal|\/react|\/react-dom)?)$/ }, (a) => ({ path: files[a.path] }));
    b.onResolve({ filter: /^@radix-ui\/react-/ }, (a) => {
      if (a.importer.startsWith(radixDir)) return undefined;
      return { path: join(radixDir, 'packages/react', a.path.slice('@radix-ui/react-'.length), 'src/index.ts') };
    });
  },
});

const COMPAT_ENTRIES = {
  react: 'index.ts',
  'react/jsx-runtime': 'jsx-runtime.ts',
  'react/jsx-dev-runtime': 'jsx-runtime.ts',
  'react-dom': 'dom.ts',
  'react-dom/client': 'client.ts',
};

/** Points every `react` / `react-dom` import, Radix's and its dependencies' included, at one runtime. */
const runtime = (kind) => ({
  name: 'runtime',
  setup(b) {
    b.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (a) => {
      if (kind === 'react') return { path: require.resolve(a.path) };
      const file = COMPAT_ENTRIES[a.path];
      if (!file) throw new Error(`@surgijs/compat has no entry for ${a.path}`);
      return { path: join(compat, file) };
    });
    // The bench entry lives outside the Radix workspace, so its own Radix imports resolve to sources here.
    b.onResolve({ filter: /^@radix-ui\/react-/ }, (a) => {
      if (a.importer.startsWith(radixDir)) return undefined;
      return { path: join(radixDir, 'packages/react', a.path.slice('@radix-ui/react-'.length), 'src/index.ts') };
    });
  },
});

async function bundle(kind) {
  const { default: surgi } = await import('../../../packages/compiler/src/esbuild.ts');
  const plugins = [kind === 'native' ? nativeRuntime() : runtime(kind)];
  if (kind === 'native') {
    plugins.push(
      surgi({ dialect: 'react', include: (path) => !path.includes('/node_modules/') && !path.startsWith(native) && !path.startsWith(core) }),
    );
  }
  if (kind === 'surgijs') {
    plugins.push(
      surgi({ target: 'react', moduleName: 'react', templates: true, include: (path) => !path.includes('/node_modules/') }),
    );
  }
  const result = await build({
    entryPoints: [join(here, hooks ? 'app-hooks.tsx' : 'app.tsx')],
    bundle: true,
    write: false,
    minify: !(profiling && kind === 'native'),
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    jsx: 'automatic',
    conditions: ['production', 'browser'],
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'none',
    logLevel: 'error',
    plugins,
  });
  return result.outputFiles[0].text;
}

function serve(files) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const name = path.slice(1).replace(/\.(html|js)$/, '');
    const js = files.get(name);
    if (!js) return res.writeHead(404).end();
    const html = `<!doctype html><meta charset="utf-8"><div id="app"></div><script type="module" src="/${name}.js"></script>`;
    res.writeHead(200, {
      'content-type': path.endsWith('.js') ? 'text/javascript' : 'text/html',
      'cache-control': 'no-store',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
    });
    res.end(path.endsWith('.js') ? js : html);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let port = 0;
const devtools = (path, method = 'GET') =>
  fetch(`http://127.0.0.1:${port}${path}`, { method }).then((r) => {
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  });

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  };
  return {
    send(method, params = {}) {
      const id = ++seq;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    close: () => ws.close(),
  };
}

async function evaluate(session, expression) {
  const { result, exceptionDetails } = await session.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

const total0 = (dt) => [...dt.values()].reduce((a, b) => a + b, 0);

async function runCase(origin, name) {
  const target = await devtools(`/json/new?${origin}/${name}.html`, 'PUT');
  const session = await connect(target.webSocketDebuggerUrl);
  try {
    await session.send('Runtime.enable');
    for (let i = 0; !(await evaluate(session, 'window.ready === true')); i++) {
      if (i > 300) throw new Error(`${name}: page did not load`);
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!profiling) return await evaluate(session, `bench(${rows}, ${runs})`);
    if (args.includes('--probe')) {
      await evaluate(session, `(() => {
        const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
        window.__probe = { n: 0, ms: 0 };
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { get() { const t = performance.now(); const v = d.get.call(this); const dt = performance.now() - t; window.__probe.ms += dt; window.__probe.n++; (window.__probe.tags ||= {})[this.tagName + (this.isConnected ? '' : '-detached')] = (window.__probe.tags[this.tagName + (this.isConnected ? '' : '-detached')] || 0) + 1; if (dt > 0.1) (window.__probe.big ||= []).push(+dt.toFixed(2)); return v; } });
      })()`);
      const res = await evaluate(session, `bench(${rows}, 5).then((r) => ({ r, p: window.__probe }))`);
      console.log(JSON.stringify(res));
      return res.r;
    }
    await session.send('Profiler.enable');
    await session.send('Profiler.setSamplingInterval', { interval: 100 });
    await session.send('Profiler.start');
    const out = await evaluate(session, `bench(${rows}, ${runs})`);
    const { profile } = await session.send('Profiler.stop');
    const self = new Map();
    const dt = new Map(profile.nodes.map((n) => [n.id, 0]));
    profile.samples.forEach((id, i) => dt.set(id, dt.get(id) + (profile.timeDeltas[i] || 0)));
    for (const n of profile.nodes) {
      const f = n.callFrame;
      const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
      self.set(key, (self.get(key) ?? 0) + dt.get(n.id));
    }
    const total = [...self.values()].reduce((a, b) => a + b, 0);
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const incl = new Map();
    for (const n of profile.nodes) {
      const seen = new Set();
      for (let id = n.id; id; id = parent.get(id)) {
        const f = byId.get(id).callFrame;
        const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
        if (seen.has(key)) continue;
        seen.add(key);
        incl.set(key, (incl.get(key) ?? 0) + dt.get(n.id));
      }
    }
    console.log('inclusive, % of total:');
    for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 60)) console.log(((v / total0(dt)) * 100).toFixed(1).padStart(5), k);
    console.log('self time, % of total:');
    for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(((v / total) * 100).toFixed(1).padStart(5), k);
    return out;
  } finally {
    session.close();
    await devtools(`/json/close/${target.id}`).catch(() => {});
  }
}

async function main() {
  if (!existsSync(join(radixDir, 'node_modules'))) setup();
  const second = hooks ? 'native' : 'surgijs';
  const files = new Map([
    ['react', await bundle('react')],
    [second, await bundle(second)],
  ]);
  if (profiling && !args.includes('--react')) { files.delete('react'); (await import('node:fs')).writeFileSync('/tmp/native.js', files.get('native')); }
  const server = await serve(files);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = mkdtempSync(join(tmpdir(), 'compat-radix-bench-'));
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'],
    { stdio: 'ignore', detached: true },
  );
  try {
    // Chrome writes the port it picked to DevToolsActivePort in the profile directory.
    for (let i = 0; ; i++) {
      try {
        port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
        if (port) {
          await devtools('/json/version');
          break;
        }
      } catch (err) {
        if (i > 100) throw err;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    // Rounds alternate the runtimes so neither always runs in the first tab.
    if (profiling) {
      await runCase(origin, args.includes('--react') ? 'react' : second);
      return;
    }
    const samples = { react: [], [second]: [] };
    for (let round = 0; round < rounds; round++) {
      const order = round % 2 ? [second, 'react'] : ['react', second];
      for (const name of order) samples[name].push(await runCase(origin, name));
    }
    const ops = Object.keys(samples.react[0]);
    const results = {};
    for (const [name, list] of Object.entries(samples)) {
      results[name] = Object.fromEntries(ops.map((op) => [op, median(list.map((r) => r[op]))]));
    }
    console.log(`Radix rows: ${rows}, runs: ${runs} x ${rounds} rounds (median ms; lower is better)\n`);
    console.log(['runtime', ...ops, 'gzip KB'].join('\t'));
    for (const [name, r] of Object.entries(results)) {
      const gzip = (gzipSync(files.get(name)).length / 1024).toFixed(1);
      console.log([name === 'react' ? 'React 19' : name === 'native' ? 'SurgiJS native' : 'SurgiJS compat', ...ops.map((op) => r[op].toFixed(2)), gzip].join('\t'));
    }
    console.log(['ratio', ...ops.map((op) => (results[second][op] / results.react[op]).toFixed(2))].join('\t'));
  } finally {
    server.close();
    const exited = new Promise((resolve) => chrome.once('exit', resolve));
    process.kill(-chrome.pid);
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

await main();
