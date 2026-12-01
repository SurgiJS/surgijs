# @surgijs/astro

## 0.1.0

### Minor Changes

- [#45](https://github.com/SurgiJS/surgijs/pull/45) [`6664578`](https://github.com/SurgiJS/surgijs/commit/6664578cb4cc1411408ae93ef7557e97a72da01a) Thanks [@banzalik](https://github.com/banzalik)! - `@surgijs/astro` is an Astro integration that renders `defineComponent` components to declarative shadow DOM and hydrates them in islands. To support it, the Vite plugin takes `generate: 'auto'` (server output in Vite's SSR graph, DOM output elsewhere), and `defineComponent` without a DOM returns a class that carries its tag, render function, schema and options.

### Patch Changes

- [#53](https://github.com/SurgiJS/surgijs/pull/53) [`92bc03d`](https://github.com/SurgiJS/surgijs/commit/92bc03d2a11d9ce543bc7a0d5b8044bc19aedb36) Thanks [@banzalik](https://github.com/banzalik)! - A component that reads `window` or `document` in its own code fails the Astro server render with its own error. Only a view compiled for the DOM, as a precompiled package such as `@surgijs/ui` ships it, renders as its host alone with a warning.

- [#51](https://github.com/SurgiJS/surgijs/pull/51) [`3a78f9e`](https://github.com/SurgiJS/surgijs/commit/3a78f9e701d7a98b88fc53c36d50eff066dd296a) Thanks [@banzalik](https://github.com/banzalik)! - A light DOM component (`shadow: false`) keeps the children it is given when hydration is on. In Astro, such a component keeps its children in the server markup, a precompiled package such as `@surgijs/ui` no longer fails the server render, kebab-case attributes set the camelCase props they stand for, `<ClientRouter />` navigation expands declarative shadow roots, and an island applies props that change after it hydrated.

- [#50](https://github.com/SurgiJS/surgijs/pull/50) [`665bf11`](https://github.com/SurgiJS/surgijs/commit/665bf110e6ebbfcd39621169b60e3f4a6b65f92e) Thanks [@banzalik](https://github.com/banzalik)! - `client:only` islands parse slot HTML through a `surgijs-astro` Trusted Types policy, so they work under `require-trusted-types-for 'script'`. Add `surgijs-astro` to the CSP `trusted-types` directive next to `surgijs`.
