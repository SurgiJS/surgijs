# Astro

`@surgijs/astro` is an Astro integration that renders SurgiJS components on the server to declarative shadow DOM and hydrates them in islands. The page is styled and readable before any JavaScript loads, and the element adopts the server nodes when its island hydrates.

```bash
npm i @surgijs/astro @surgijs/core @surgijs/compiler
```

```js
// astro.config.mjs
import surgijs from '@surgijs/astro';
import { defineConfig } from 'astro/config';

export default defineConfig({ integrations: [surgijs()] });
```

```json
// tsconfig.json
{ "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "@surgijs/core" } }
```

Astro 5 and later are supported; CI runs the example in a browser on Astro 5, 6 and 7.

## Components

Write a component as in any other project and import its `defineComponent` export into an `.astro` file:

```tsx
// src/components/counter.tsx
import { defineComponent, useState, type ReactiveProps } from '@surgijs/core';

const Counter = (props: ReactiveProps<{ title?: string; step?: number }>) => {
  const [count, setCount] = useState(0);
  return (
    <div class="card">
      <h3>{props.title}</h3>
      <output>{count}</output>
      <button onClick={() => setCount((c) => c + (props.step() ?? 1))}>Add</button>
      <slot></slot>
    </div>
  );
};

export const MyCounter = defineComponent('my-counter', Counter, { title: String, step: Number }, { styles: '.card { padding: 1rem }' });
```

```astro
---
import { MyCounter } from '../components/counter.tsx';
---

<MyCounter client:load title="Clicks" step={2}>
  <em>Slotted text</em>
</MyCounter>
```

The page contains `<my-counter title="Clicks" step="2"><template shadowrootmode="open">…</template>…</my-counter>`. The integration renders `options.styles` into the shadow root as `<style data-s>`, so the component is styled before it upgrades.

## How it works

- **Compilation.** The integration adds the SurgiJS Vite plugin with `generate: 'auto'`. Modules in Astro's server graph compile for the server (element trees for `@surgijs/core/server`) and modules in the browser graph compile for the DOM. The same `.tsx` file serves both, so no `?ssr` import is needed.
- **Server rendering.** Without a DOM, `defineComponent` returns a class that holds the tag, the render function, the schema and the options. The renderer reads them and calls the streaming renderer of `@surgijs/core/server`, so async components work. Props go to the host as attributes and reach the view as the element would read them: a literal `step="5"` is the number `5`, a `Boolean` prop with an empty value is `true`, and `Object` and `Array` props are JSON. A kebab-case attribute sets the camelCase prop it stands for, so `max-count="10"` reaches the view as `maxCount` with the value `10`, as it does in the browser.
- **Hydration.** `client:*` directives hydrate as in any Astro island. The integration calls `enableHydration()` before an island runs. Loading the component module defines the custom element, which upgrades the server markup in place.
- **Prop updates.** Astro calls the island's client entry again when its `props` attribute changes. The element receives the props that changed through its properties (or attributes, for names that are not component props), and a prop that is gone is cleared.

## Slots

The default slot becomes the light DOM of the host, and a named slot is wrapped in an element that carries the `slot` attribute:

```astro
<s-card client:visible>
  <h2 slot="title">Heading</h2>
  Body text
</s-card>
```

The wrapper is `display: contents`, so it does not change the layout.

## Directives

| Directive | Result |
| --- | --- |
| none | Server markup only. The element still upgrades if any island on the page loads the same module. |
| `client:load`, `client:idle`, `client:visible`, `client:media` | Server markup, then the element adopts it when the directive fires. |
| `client:only="@surgijs/astro"` | No server markup. The island creates the element in the browser. |

## Page transitions

`<ClientRouter />` parses the next page with `DOMParser`, which leaves `<template shadowrootmode>` as an inert element instead of a shadow root. The integration adds a small script to every page that expands the declarative shadow roots of the incoming document on `astro:before-swap`. It parses each host again with `setHTMLUnsafe`, so the roots are the ones the page parser makes and an element that calls `attachShadow` in its constructor keeps working. Browsers without `setHTMLUnsafe` get an imperative root instead. Each element then upgrades with its shadow root in place and hydrates it, and nothing in your pages changes.

## Light DOM components

A component with `{ shadow: false }` has no shadow root to send, so the server writes the host with its attributes and the slot content as children. The element takes those children as `props.children` and renders around them when it upgrades:

```tsx
export const MyBadge = defineComponent('my-badge', (props: ReactiveProps<{}>) => <span>{props.children}</span>, {}, { shadow: false });
```

Until then the page shows the children as plain content.

## Packages compiled for the DOM

A package that ships built output, such as `@surgijs/ui`, carries views compiled for the DOM, which read `document` while they render. The integration renders such a component as its host alone, with attributes and slot content, and logs one warning per tag. Only a view that fails in the runtime's template parsing without `document` counts as compiled for the DOM; a component that reads `window` or `document` in its own code fails the render, so the error reaches you. The page renders, and the element renders itself in the browser. For server markup of a `@surgijs/ui` component, call its server function and insert the string:

```astro
---
import { renderButton } from '@surgijs/ui/server';
---

<Fragment set:html={renderButton({ variant: 'primary' }, 'Save')} />
```

Import the component module on the client too, so the element is defined and upgrades the markup.

## Sharing `.tsx` with another renderer

The Vite plugin compiles every `.jsx` and `.tsx` file outside `node_modules`. When a project also uses `@astrojs/react`, `@astrojs/preact` or another JSX renderer, narrow the files SurgiJS takes with `include`, and give the other renderer the rest with its own `include` option:

```js
// astro.config.mjs
import surgijs from '@surgijs/astro';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

export default defineConfig({
  integrations: [
    surgijs({ include: /\/src\/components\/surgi\/.*\.tsx$/ }),
    react({ include: ['**/react/*'] }),
  ],
});
```

`include` takes a `RegExp` or a function. Both receive the file path without its query string. Set the JSX runtime per file as well: SurgiJS files use `jsxImportSource: "@surgijs/core"` from `tsconfig.json`, and a React file starts with `/** @jsxImportSource react */`.

## Trusted Types

With `client:only`, the island parses the slot HTML that Astro rendered on the server. Under `require-trusted-types-for 'script'` that markup goes through a policy named `surgijs-astro`, next to the runtime's [`surgijs`](/guide/jsx#trusted-types) policy:

```http
Content-Security-Policy: require-trusted-types-for 'script'; trusted-types surgijs surgijs-astro
```

The policy is private to the client module. Other directives hydrate server markup and create no policy.

## Limits

- A closed shadow root renders as an open declarative shadow root on the server. After upgrade the element uses the same root.
- Props that are functions or `undefined` are not passed to the element. Pass data and handle events with `addEventListener` or `defineEvent` on the client.
- Slot content of a mounted island is not updated when Astro calls the client entry again; only props are.

## Options

```js
surgijs({ include, moduleName, devtools });
```

They go to the Vite plugin (see [`@surgijs/compiler`](/api/compiler)). `include` limits the files it compiles, as described in [Sharing `.tsx` with another renderer](#sharing-tsx-with-another-renderer). `generate` is always `'auto'`.

The [`apps/astro`](https://github.com/SurgiJS/surgijs/tree/main/apps/astro) example shows `client:load`, `client:visible`, no directive and `client:only` on one page, together with a light DOM component, a `@surgijs/ui` button and `<ClientRouter />`.
