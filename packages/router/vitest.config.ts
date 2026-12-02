import { defineProject } from 'vitest/config';
import { workspaceSources } from '../../tools/vite-workspace.ts';
import surgi from '../compiler/src/vite.ts';

export default defineProject({
  plugins: [surgi({ include: /\/test\/surgi\/.*\.tsx$/ })],
  ...workspaceSources,
  test: {
    name: 'router',
    environment: 'happy-dom',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
  },
});
