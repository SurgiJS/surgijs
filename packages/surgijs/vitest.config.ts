import { defineProject } from 'vitest/config';
import { workspaceSources } from '../../tools/vite-workspace.ts';
import surgi from '../compiler/src/vite.ts';

export default defineProject({
  plugins: [surgi({ include: (id) => /\.[jt]sx$/.test(id) && !id.endsWith('.react.tsx') }), surgi({ dialect: 'react', include: /\.react\.tsx$/ })],
  ...workspaceSources,
  esbuild: { jsx: 'preserve' },
  test: {
    name: 'surgijs',
    environment: 'happy-dom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
