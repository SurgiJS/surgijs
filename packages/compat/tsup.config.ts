import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'jsx-runtime': 'src/jsx-runtime.ts',
    dom: 'src/dom.ts',
    client: 'src/client.ts',
    server: 'src/server.ts',
    'test-utils': 'src/test-utils.ts',
    'react-server': 'src/react-server.ts',
    'dom-server-components': 'src/dom-server-components.ts',
  },
  format: ['esm'],
  target: 'es2022',
  platform: 'browser',
  splitting: true,
  treeshake: true,
  dts: { compilerOptions: { ignoreDeprecations: '6.0' } },
  sourcemap: true,
  clean: true,
});
