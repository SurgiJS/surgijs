---
layout: home

hero:
  name: SurgiJS
  text: Compiled Web Components on JSX
  tagline: Templates compile to cloned DOM and direct bindings. Each binding writes to the DOM once per change. The runtime has zero dependencies and weighs about 7.1 KB gzip.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Benchmark
      link: /guide/performance

features:
  - title: Fine-grained updates
    details: Signals drive bindings directly. A label change rewrites one text node.
  - title: Standard custom elements
    details: defineComponent produces a real custom element with typed attributes, property reflection, shadow or light DOM and form association.
  - title: Small and tree-shakable
    details: A counter app compiles to about 4.3 KB gzip. A bundle that uses only useState is under 1 KB.
  - title: SSR with declarative shadow DOM
    details: The compiler emits string concatenation for the server and the client adopts existing nodes on hydration.
---

## Packages

| Package | Purpose | Guide | Reference |
| --- | --- | --- | --- |
| `@surgijs/core` | Signals, hooks, `defineComponent`, control flow, SSR and hydration | [Reactivity](/guide/reactivity), [Components](/guide/components) | [API](/api/) |
| `@surgijs/compiler` | JSX compiler for Vite and esbuild | [JSX to DOM](/guide/jsx) | [API](/api/compiler) |
| `@surgijs/store` | State, remote data, URL sync | [Store](/guide/store), [Routing](/guide/routing) | [API](/api/store) |
| `@surgijs/testing` | Vitest helpers: `render`, `fireEvent`, DOM stubs | [Testing](/guide/testing) | [API](/api/testing) |
| `@surgijs/astro` | Astro integration with SSR and islands | [Astro](/guide/astro) | [API](/api/astro) |
| `@surgijs/ui` | Accessible web components | [UI components](/ui/) | [Button](/ui/button) |

There is no separate router package: see [Routing](/guide/routing) for Astro, Next.js and single-page apps.
