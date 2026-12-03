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
| `dialect` | none | `'react'` compiles components written for React into `@surgijs/core` components, see [React dialect](#react-dialect) |

A file without JSX comes back unchanged with `changed: false`.

## React target

`target: 'react'` leaves component semantics to the runtime: every element becomes a call to `jsx` / `jsxs` from `<moduleName>/jsx-runtime`, with `moduleName` defaulting to `react`, so the output runs on React itself or on `@surgijs/compat`. The compiler adds two optimizations on top of the automatic JSX transform:

- A host element built only from literals (no spread, `ref`, handler or expression) is created once at module load. The runtime receives the same element on every render and skips that subtree.
- With `templates: true`, a static host subtree of two or more elements inside a host element becomes one `staticElement(html)` that the runtime clones from a parsed `<template>`. Subtrees the HTML parser would rebuild differently (`<p>`, `<a>`, tables, form controls, `style` objects, mixed-case HTML attributes, adjacent text nodes) stay elements. `staticElement` comes from `@surgijs/compat/jsx-runtime`; React has no such export, so leave `templates` off when compiling for React.

```ts
compile(source, { filename: 'button.tsx', target: 'react', moduleName: '@surgijs/compat', templates: true });
```

## React dialect

`dialect: 'react'` compiles source written for React (`forwardRef`, destructured props, `const` values derived from props, `asChild`) into `@surgijs/core` components. The component runs once and binds each prop to the signal behind it, so a state change updates the DOM without calling the component again. The sources stay as written; a file without a component comes back unchanged.

| React source | Output |
| --- | --- |
| `({ a, b = 1, ...rest })`, `const { a } = props` | one getter per prop, the default applies while the prop is `undefined`, `rest` stays a bag of getters |
| `const x = a * 2` in a component | `x` is a memo that reads `a` |
| `const Comp = asChild ? Slot : 'div'` used as `<Comp />` | the element type follows the condition |
| `<Comp {...props} ref={ref} />` | props pass on as getters, `ref` as the object or function it is |
| `<Button><a /></Button>` | the only element child of a component is an element descriptor, `el(type, props)`, so a component such as `Slot` can render it with more props |
| `props = unwrap(props)` on a destructured prop | the prop becomes a getter of the new value |

Props must be destructured at the top of the component or read as `props.name`; nested patterns and computed keys throw a `SyntaxError`. The helpers the output calls (`prop`, `rest`, `memo`, `dyn`, `lazy`, `thunks`, `unbag`, `box`, `el`, `forwardRef`, `createRef`, `bag`, `tup`, `field`, `restArg`, `list`, `values`, `str`, `change`) live in `@surgijs/core/internal`, which is not part of the semver contract: compile and run with the same version of `@surgijs/core`.

```ts
compile(source, { filename: 'label.tsx', dialect: 'react' });
```

### Hooks

`import … from 'react'` in a compiled file resolves to `@surgijs/core/react`, a tree-shakeable module with the React names: `useState` returns a signal, `useRef` a stable `{ current }` object, `useMemo` a memo, `useEffect` / `useLayoutEffect` / `useInsertionEffect` one effect, plus `useReducer`, `useId`, `createContext`, `useContext`, `forwardRef`, `createRef`, `memo` and `startTransition` (which runs its callback at once). The module also exports `Fragment`, `Children` (`toArray`, `count`, `forEach`, `map`, `only`), `isValidElement` and `cloneElement`, which work on element descriptors. `import … from 'react-dom'` resolves to `@surgijs/core/react-dom` with `createPortal` and `flushSync`. There is no scheduler and no reconciler: a component runs once.

| React source | Output |
| --- | --- |
| `useEffect(fn, [a, b])`, `useMemo(fn, [a, b])` | the dependencies are tracked, `fn` runs untracked; `[]` runs once |
| `useCallback(fn, deps)` | `fn` itself; it reads the latest values when called |
| a closure an effect creates, such as its cleanup | reads the values of the run that created it, as in React |
| `function useX({ a, b }, c)` and `const useX = …` | the hook takes its arguments as getters, so a value that changes reaches the hook without calling it again |
| `const [x, setX] = useX({ a })`, `const { v } = useX(a)` | `x` and `v` are getters of the part the hook returns |
| `aria-*` and `data-*` attributes on an element | a boolean is written as `"true"` or `"false"` |
| `onChange` on an element | fires for the form controls below it, on `input` for text, `click` for a checkbox or radio and `change` otherwise, when their value changes |
| `event.isPropagationStopped()`, `event.isDefaultPrevented()`, `event.persist()` | read the native event |
| `typeof children === 'function'` | is false for an element descriptor, so a descriptor is not mistaken for a render prop |
| `render={({ a }) => …}` or `{({ a }) => …}` on a component | `a` is a getter that follows the field of the object the component passes; a component that hands over a memoized object literal passes it live, so `a && <B />` updates in place without calling the render prop again |
| a conditional element beside other children (`<><A />{a && <B />}</>`) | has a memo of its own, so what it reads does not rerun the insertion that created the list |
| a render prop that returns an element | the element is a descriptor, created where the prop's caller mounts it |
| a component's `return cond ? <A /> : null` | re-evaluated when the condition changes |
| a ref callback that returns a function | the function runs when the element's owner is disposed |

A custom hook is any function or `const` arrow named `use…` in the file, and the same rewrite applies to hooks in dependencies when they are compiled with the dialect, so a hook such as Radix's `useControllableState` compiles unchanged. A hook that returns an object or array literal hands its parts over as getters; any other result is a getter of the value.

The compiler reports what the model cannot keep: `useTransition`, `useDeferredValue`, `useSyncExternalStore`, `useImperativeHandle`, `useOptimistic`, `useActionState`, `use`, an early `return` that depends on a prop or state, and `React.*` members `@surgijs/core/react` lacks. These are warnings; patterns it cannot lower, such as a nested destructuring pattern of a hook result, throw a `SyntaxError` with `file:line`.

`render(<App />)` and `rerender(<App />)` (testing libraries) receive the element as a descriptor, so the mounting helper creates it inside its own root.

## @surgijs/compiler/vite

```ts
import surgi from '@surgijs/compiler/vite';

surgi({ include, moduleName, generate, devtools, target, templates, dialect });
```

`devtools` loads `<moduleName>/devtools` while `vite` is serving. It is on for `@surgijs/core`. A custom `moduleName` that exports `./devtools` turns it on with `devtools: true`. `target: 'react'` turns devtools and the `defineComponent` hot-reload hook off.

Runs before other transforms (`enforce: 'pre'`) and sets `esbuild.jsx` to `preserve`. Imports with a `?ssr` query compile for the server.

## @surgijs/compiler/esbuild

```ts
import surgi from '@surgijs/compiler/esbuild';

surgi({ include, moduleName, generate, target, templates, dialect });
```

Loads `.jsx` / `.tsx` files, compiles them and attaches an inline source map.

## Warnings

In a file with JSX, a shorthand property that names a getter (`{ label }`) compiles to `label: label()`: the object holds the value read at creation and later updates do not reach it. `compile()` returns such cases in `warnings` (`message`, `line`, `column`); the Vite plugin reports them through `this.warn` and the esbuild plugin through `warnings`. Write `label: () => label()` to keep the value live, or `label: label()` when the snapshot is intended; neither form warns.

## unwrapGetterReads(code, filename)

The pass that inserts `()` after getter reads (`useState`/`createSignal` values, memos, context values, props). The compiler runs it first; it is exported for tools that need the same rewrite.
