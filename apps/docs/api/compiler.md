# @surgijs/compiler

## compile(code, options?)

```ts
import { compile } from '@surgijs/compiler';

const { code, changed, map } = compile(source, { filename: 'app.tsx' });
```

| Option | Default | Meaning |
| --- | --- | --- |
| `filename` | `'input.tsx'` | used for parsing mode and the source map |
| `moduleName` | `'@surgijs/core'` | runtime package of the generated imports: `<moduleName>/internal` on the client, `<moduleName>/server` for SSR |
| `generate` | `'dom'` | `'ssr'` emits element trees for `<moduleName>/server`: nested components are calls, holes escape text. The Vite plugin also takes `'auto'`: modules in Vite's SSR graph compile for the server, the rest for the DOM |
| `sourceMap` | `true` | returns a V3 source map as JSON in `map` |
| `target` | `'surgijs'` | `'react'` compiles JSX with React semantics for a React-compatible runtime, see [React target](#react-target) |
| `templates` | `false` | with `target: 'react'`, turns static host subtrees into cloned templates |

A file without JSX comes back unchanged with `changed: false`.

## React target

`target: 'react'` leaves component semantics to the runtime: every element becomes a call to `jsx` / `jsxs` from `<moduleName>/jsx-runtime`, with `moduleName` defaulting to `react`, so the output runs on React itself or on `@surgijs/compat`. The compiler adds two optimizations on top of the automatic JSX transform:

- A host element built only from literals (no spread, `ref`, handler or expression) is created once at module load. The runtime receives the same element on every render and skips that subtree.
- With `templates: true`, a static host subtree of two or more elements inside a host element becomes one `staticElement(html)` that the runtime clones from a parsed `<template>`. Subtrees the HTML parser would rebuild differently (`<p>`, `<a>`, tables, form controls, `style` objects, mixed-case HTML attributes, adjacent text nodes) stay elements. `staticElement` comes from `@surgijs/compat/jsx-runtime`; React has no such export, so leave `templates` off when compiling for React.

```ts
compile(source, { filename: 'button.tsx', target: 'react', moduleName: '@surgijs/compat', templates: true });
```

## @surgijs/compiler/vite

```ts
import surgi from '@surgijs/compiler/vite';

surgi({ include, moduleName, generate, devtools, target, templates });
```

`devtools` loads `<moduleName>/devtools` while `vite` is serving. It is on for `@surgijs/core`. A custom `moduleName` that exports `./devtools` turns it on with `devtools: true`. `target: 'react'` turns devtools and the `defineComponent` hot-reload hook off.

Runs before other transforms (`enforce: 'pre'`) and sets `esbuild.jsx` to `preserve`. Imports with a `?ssr` query compile for the server.

## @surgijs/compiler/esbuild

```ts
import surgi from '@surgijs/compiler/esbuild';

surgi({ include, moduleName, generate, target, templates });
```

Loads `.jsx` / `.tsx` files, compiles them and attaches an inline source map.

## Warnings

In a file with JSX, a shorthand property that names a getter (`{ label }`) compiles to `label: label()`: the object holds the value read at creation and later updates do not reach it. `compile()` returns such cases in `warnings` (`message`, `line`, `column`); the Vite plugin reports them through `this.warn` and the esbuild plugin through `warnings`. Write `label: () => label()` to keep the value live, or `label: label()` when the snapshot is intended; neither form warns.

## unwrapGetterReads(code, filename)

The pass that inserts `()` after getter reads (`useState`/`createSignal` values, memos, context values, props). The compiler runs it first; it is exported for tools that need the same rewrite.
