import { defineProject } from 'vitest/config';
import { workspaceSources } from '../../tools/vite-workspace.ts';
import surgi from '../compiler/src/vite.ts';

export default defineProject({
  plugins: [surgi({ target: 'react', moduleName: '@surgijs/compat', templates: true })],
  ...workspaceSources,
  esbuild: { jsx: 'preserve' },
  test: {
    name: 'compat',
    environment: 'happy-dom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
