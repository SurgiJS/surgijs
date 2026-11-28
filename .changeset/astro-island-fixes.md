---
"@surgijs/core": patch
"@surgijs/astro": patch
---

A light DOM component (`shadow: false`) keeps the children it is given when hydration is on. In Astro, such a component keeps its children in the server markup, a precompiled package such as `@surgijs/ui` no longer fails the server render, kebab-case attributes set the camelCase props they stand for, `<ClientRouter />` navigation expands declarative shadow roots, and an island applies props that change after it hydrated.
