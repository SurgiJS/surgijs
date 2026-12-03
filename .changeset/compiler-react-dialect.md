---
"@surgijs/compiler": minor
"@surgijs/core": minor
---

Add `dialect: 'react'` to the compiler and the Vite and esbuild plugins. It compiles components and hooks written for React (`forwardRef`, destructured props, derived constants, `asChild`, `useState`, `useMemo`, `useEffect`, custom hooks) into `@surgijs/core` components that bind props to signals, with no React-compatible runtime. `@surgijs/core/react` provides the React names as signals and effects, and `@surgijs/core/internal` gains the helpers the output calls. A component now receives `ref` as the object or function it was given instead of a getter. A `ref` callback may return a cleanup function, `Context.Provider` gives its value to elements the children return lazily, and a read-only DOM property such as `input.form` is set as an attribute.

A list a function returns, with an item that reads a signal, writes on its own when the item changes; the function that created the list does not run again. A property whose value is `undefined` is removed as an attribute instead of being assigned.
