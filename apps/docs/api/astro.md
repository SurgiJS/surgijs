# @surgijs/astro

Reference for `@surgijs/astro`. The [Astro guide](../guide/astro) explains how rendering, hydration and slots work.

```bash
npm i @surgijs/astro @surgijs/core @surgijs/compiler
```

| Entry point | Contents |
| --- | --- |
| `@surgijs/astro` | The integration (default export `surgijs`, also a named export) and the `SurgiAstroOptions` type |
| `@surgijs/astro/server` | The renderer Astro loads on the server |
| `@surgijs/astro/client` | The renderer Astro loads in the browser; hydrates islands |
| `@surgijs/astro/hydrate` | Turns on hydration with `enableHydration()` before an island runs |
| `@surgijs/astro/transitions` | Expands declarative shadow roots in pages that `<ClientRouter />` swaps in |

You do not import the last four yourself. The integration registers them.

## surgijs(options?)

```js
// astro.config.mjs
import surgijs from '@surgijs/astro';
import { defineConfig } from 'astro/config';

export default defineConfig({ integrations: [surgijs()] });
```

Returns an Astro integration named `@surgijs/astro`. In `astro:config:setup` it:

1. registers the server and client renderers;
2. injects `@surgijs/astro/hydrate` before hydration, so islands adopt the server markup;
3. injects `@surgijs/astro/transitions` on every page;
4. adds the SurgiJS Vite plugin with `generate: 'auto'` (DOM output in the browser, string output in Astro's SSR graph);
5. sets `ssr.noExternal` for `@surgijs/*`, so those packages are compiled together with your code.

### Options

| Option | Meaning |
| --- | --- |
| `include` | Files the compiler transforms: a `RegExp` or `(id) => boolean`. Default: `.jsx` and `.tsx` outside `node_modules`. Use it for packages that ship uncompiled `.tsx`. |
| `moduleName` | The runtime package compiled code imports from. Default `@surgijs/core`. |
| `devtools` | Loads `<moduleName>/devtools` while the dev server runs. On for `@surgijs/core`, off for a custom `moduleName`. |

They are the same options as the [compiler plugin](./compiler). `generate` is always `'auto'`.

## Client directives

`client:load`, `client:idle`, `client:visible` and `client:media` render on the server and hydrate when the directive fires. `client:only="@surgijs/astro"` renders in the browser only. A component with no directive renders on the server only. See [Directives](../guide/astro#directives).

## Page transitions

`expandShadowRoots(root)` in `@surgijs/astro/transitions` turns each `<template shadowrootmode>` under `root` into a live shadow root. The module listens to `astro:before-swap` and runs it on the incoming document, because `DOMParser` leaves declarative shadow roots as inert templates. It uses `setHTMLUnsafe` when the browser has it and `attachShadow` otherwise. See [Page transitions](../guide/astro#page-transitions).

## Compatibility

Astro 5 and later. CI runs the example in a browser on Astro 5, 6 and 7.
