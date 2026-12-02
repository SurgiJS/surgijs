# SurgiJS

Compiled Web Components on JSX/TSX. The compiler hoists static HTML into templates and turns every dynamic expression into a direct binding, so a state change performs one DOM write per affected binding. The runtime has zero dependencies: about 6.9 KB gzip for everything, about 4.3 KB for a compiled counter app.

- Signals with microtask batching, memos, effects, ownership and context.
- `defineComponent` creates standard custom elements: typed attributes, property reflection, shadow or light DOM, form association.
- `For`, `Show`, `Switch`, `Portal`, `ErrorBoundary`, `createResource`.
- SSR to declarative shadow DOM with nested components, control flow, streaming (`renderToStream`) and hydration that adopts server nodes.
- Vite / Rollup and esbuild plugins with source maps, and an [Astro integration](https://surgijs.github.io/surgijs/guide/astro).

## Install

```bash
npm i @surgijs/core
npm i -D @surgijs/compiler
```

```ts
// vite.config.ts
import surgi from '@surgijs/compiler/vite';

export default { plugins: [surgi()] };
```

```json
// tsconfig.json
{ "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "@surgijs/core" } }
```

## Counter

```tsx
import { defineComponent, useEffect, useState, type ReactiveProps } from '@surgijs/core';

export interface CounterProps {
  step?: number;
  title?: string;
}

export const Counter = (props: ReactiveProps<CounterProps>) => {
  const [count, setCount] = useState(0);
  const { title, step } = props;
  useEffect(() => {
    console.log(`Title updated: ${title}`);
    return () => console.log('Cleanup effect');
  });
  return (
    <div class="card">
      <h3>{title ?? 'Counter'}</h3>
      <p>Value: {count}</p>
      <button onClick={() => setCount((c) => c + (step() ?? 1))}>Add</button>
    </div>
  );
};

export const MyCounter = defineComponent('my-counter', Counter, { step: Number, title: String });
```

```html
<my-counter title="Clicks" step="2"></my-counter>
```

Props are getters. JSX reads them reactively (`{title}`); plain TypeScript code calls them (`step()`).

## Benchmark

Changing every label, ms, headless Chrome 157 ([method and full results](https://surgijs.github.io/surgijs/guide/performance)):

| Library | 1 000 rows | 10 000 rows |
| --- | ---: | ---: |
| Native | 0.37 | 3.98 |
| **SurgiJS** | **0.49** | **4.39** |
| lit-html 3.3 | 0.61 | 5.51 |
| FAST Element 3.1 | 0.71 | 6.91 |
| Inferno 10 | 0.88 | 8.24 |
| Solid 1.9 | 0.90 | 8.69 |
| Svelte 5 | 1.48 | 10.96 |
| React 19 | 1.57 | 12.51 |
| Vue 3 | 2.06 | 22.68 |

Run it locally with `pnpm bench` (`pnpm bench surgijs solid --rows 10000` for a subset).

## Packages

| Package | Contents |
| --- | --- |
| [`@surgijs/core`](packages/surgijs) | runtime: `@surgijs/core`, `@surgijs/core/server`, `@surgijs/core/hydrate`, `@surgijs/core/jsx-runtime` |
| [`@surgijs/compiler`](packages/compiler) | `compile()`, `@surgijs/compiler/vite`, `@surgijs/compiler/esbuild` |
| [`@surgijs/astro`](packages/astro) | Astro integration: server rendering to declarative shadow DOM and hydration in islands |
| [`@surgijs/store`](packages/store) | framework-agnostic store: one object, lazy remotes, deep-equal watches |
| [`@surgijs/router`](packages/router) | router: typed params and query, guards, loaders, history modes, SSR with hydration and store integration; adapters for SurgiJS, React, Vue, Svelte, Angular |
| [`@surgijs/ui`](packages/ui) | accessible web components themed with CSS custom properties, with SSR |
| [`@surgijs/testing`](packages/testing) | test helpers: `render`, `flush`, `fireEvent` and stubs for browser APIs that happy-dom lacks |

## Links

- Documentation: https://surgijs.github.io/surgijs/
- Coming from React: https://surgijs.github.io/surgijs/guide/from-react
- For AI coding agents: https://surgijs.github.io/surgijs/llms.txt, https://surgijs.github.io/surgijs/llms-full.txt
- Playground: https://surgijs.github.io/surgijs/playground/ ([`apps/playground`](apps/playground))
- Storybook: https://surgijs.github.io/surgijs/storybook/ ([`apps/storybook`](apps/storybook))
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## License

[MIT](LICENSE)
