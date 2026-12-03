---
"@surgijs/compiler": minor
"@surgijs/core": minor
---

Add `dialect: 'react'` to the compiler and the Vite and esbuild plugins. It compiles components written for React (`forwardRef`, destructured props, derived constants, `asChild`) into `@surgijs/core` components that bind props to signals, with no React-compatible runtime. `@surgijs/core/internal` gains the helpers the output calls. A component now receives `ref` as the object or function it was given instead of a getter.
