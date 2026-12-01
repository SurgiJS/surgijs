# @surgijs/testing

Reference for every export of `@surgijs/testing`. The [Testing guide](../guide/testing) shows how the pieces fit together in a test.

```bash
npm i -D @surgijs/testing happy-dom
```

`@surgijs/core` is a peer dependency. The helpers target Vitest with the `happy-dom` environment.

| Entry point | Contents |
| --- | --- |
| `@surgijs/testing` | `render`, `cleanup`, `fireEvent`, `createEvent`, `flush`, `settle`, `installDomStubs` |
| `@surgijs/testing/setup` | Vitest setup file: installs the DOM stubs and calls `cleanup()` after each test |
| `@surgijs/testing/stubs` | `installDomStubs` alone |

## render

```ts
render<E extends Element = Element>(ui: Renderable, options?: RenderOptions): RenderResult<E>
```

Mounts `ui`, flushes the effects queue and returns a view.

`Renderable` is any of:

| Value | Result |
| --- | --- |
| JSX (`<Counter />`) | The node the JSX makes. |
| A function returning JSX | Called once, untracked, inside a reactive root. |
| A tag name (`'my-counter'`) | A new element; `options.props` are applied before it connects. |
| An HTML string (`'<my-counter step="2"></my-counter>'`) | Parsed with a `<template>` and mounted. |

### RenderOptions

| Option | Default | Meaning |
| --- | --- | --- |
| `props` | none | For a tag name: each key is set as a property when the element has it. Otherwise `true` sets an empty attribute, `false`, `null` and `undefined` set none, and other values are stringified. |
| `container` | a new `<div>` in `document.body` | Mount into this element. `unmount()` removes only the nodes `render` added. |

### RenderResult

| Member | Description |
| --- | --- |
| `container` | The element the view is mounted in. |
| `element` | The first element child of `container`. |
| `query(selector)` | The first match or `null`. Looks inside open shadow roots as well. |
| `queryAll(selector)` | Every match in document order, shadow roots included. |
| `get(selector)` | Like `query`, but throws `No element matches "<selector>".` |
| `text()` | The text of the container and its shadow roots with whitespace collapsed, without `<style>` and `<script>`. |
| `flush()` | Runs queued effects now. |
| `unmount()` | Disposes the reactive scope, removes the nodes and, for a container `render` made, the container. Calling it twice is safe. |

## cleanup

`cleanup()` unmounts every view that `render` mounted and has not been unmounted. A view whose teardown throws does not stop the others; one error is rethrown as is, several as an `AggregateError`. `@surgijs/testing/setup` runs it in `afterEach`.

## fireEvent

```ts
fireEvent(target: EventTarget, event: string | Event, init?: Record<string, unknown>): boolean
```

Dispatches the event, then flushes the effects it caused. Returns `false` when a listener called `preventDefault()`. A string type makes an event through `createEvent`; an `Event` instance is dispatched as is.

Shortcuts:

| Call | Does |
| --- | --- |
| `fireEvent.click(target, init?)` | `click` |
| `fireEvent.keyDown(target, key, init?)` | `keydown` with `key` |
| `fireEvent.keyUp(target, key, init?)` | `keyup` with `key` |
| `fireEvent.focus(target)`, `fireEvent.blur(target)` | `focus`, `blur` (these do not bubble) |
| `fireEvent.submit(target)` | `submit` |
| `fireEvent.input(control, value)` | Sets `value` (or `checked` for a boolean), then fires `input`. |
| `fireEvent.change(control, value)` | Sets `value` (or `checked` for a boolean), then fires `change`. |

`input` and `change` set the value through the prototype's native setter, so a component that defines its own property on the instance is bypassed, as a user typing would bypass it.

## createEvent

```ts
createEvent(type: string, init?: Record<string, unknown>): Event
```

Makes an event that bubbles, is composed (crosses shadow roots) and is cancelable unless `init` says otherwise. `focus` and `blur` do not bubble by default. The class follows the type:

| Type | Class |
| --- | --- |
| `click`, `dblclick`, `contextmenu`, `mousedown`, `mouseup`, `mousemove`, `mouseover`, `mouseout`, `mouseenter`, `mouseleave` | `MouseEvent` |
| `pointerdown`, `pointerup`, `pointermove`, `pointerover`, `pointerout`, `pointerenter`, `pointerleave`, `pointercancel` | `PointerEvent`, or `MouseEvent` when the environment has no `PointerEvent` |
| `keydown`, `keyup`, `keypress` | `KeyboardEvent` |
| `focus`, `blur`, `focusin`, `focusout` | `FocusEvent` |
| `input` | `InputEvent` |
| any other type with `detail` in `init` | `CustomEvent` |
| any other type | `Event` |

## flush and settle

| Function | Description |
| --- | --- |
| `flush()` | The `flush` of `@surgijs/core`: runs queued memos, render effects and effects now. |
| `settle()` | Returns a promise. Flushes, waits one microtask and flushes again, for an effect that queues more work as it runs. |

## installDomStubs

```ts
installDomStubs(options?: { force?: boolean }): () => void
```

Adds the browser APIs that happy-dom lacks and components touch, and returns a function that restores the previous state. An API the environment already has is kept unless `force` is `true`. Stubs from several calls restore in any order.

| API | Stub |
| --- | --- |
| `HTMLElement.prototype.attachInternals` | A `FakeInternals` object per element: `form` (the closest form), `value`, `flags`, `message`, `states` (a `Set`), `setFormValue(value)` and `setValidity(flags?, message?)`. It stores what it receives, so a test can read it. |
| `matchMedia` | Never matches; listeners do nothing. |
| `ResizeObserver`, `IntersectionObserver` | Observers that never report. |
| `Element.prototype.scrollIntoView` | Does nothing. |

Layout, focus delegation across shadow roots and real `ElementInternals` validation differ in a browser. Cover them with a browser test such as Playwright.

## Types

`Renderable`, `RenderOptions`, `RenderResult`, `StubOptions`, `FakeInternals`.
