# @surgijs/testing

Test helpers for [SurgiJS](https://github.com/SurgiJS/surgijs) components in Vitest with happy-dom: `render`, `flush`, `fireEvent` and stubs for browser APIs that happy-dom lacks.

```bash
npm i -D @surgijs/testing happy-dom
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import surgi from '@surgijs/compiler/vite';

export default defineConfig({
  plugins: [surgi()],
  esbuild: { jsx: 'preserve' },
  test: { environment: 'happy-dom', setupFiles: ['@surgijs/testing/setup'] },
});
```

`@surgijs/testing/setup` installs the stubs and unmounts every rendered view after each test.

```tsx
import { expect, it } from 'vitest';
import { fireEvent, render } from '@surgijs/testing';
import { Counter } from './counter';

it('adds one per click', () => {
  const view = render(<Counter />);
  fireEvent.click(view.get('button'));
  expect(view.get('p').textContent).toBe('Value: 1');
});
```

Entry points: `@surgijs/testing` (`render`, `cleanup`, `fireEvent`, `createEvent`, `flush`, `settle`, `installDomStubs`), `@surgijs/testing/stubs` (`installDomStubs`) and `@surgijs/testing/setup` (Vitest setup file).

Documentation: https://surgijs.github.io/surgijs/guide/testing
