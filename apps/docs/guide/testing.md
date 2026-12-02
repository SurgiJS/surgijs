# Testing

`@surgijs/testing` mounts components in happy-dom, runs the effects an interaction causes and supplies the browser APIs that happy-dom lacks. It targets Vitest.

```bash
npm i -D @surgijs/testing happy-dom
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import surgi from '@surgijs/compiler/vite';

export default defineConfig({
  plugins: [surgi()],
  esbuild: { jsx: 'preserve' },
  test: { environment: 'happy-dom', setupFiles: ['@surgijs/testing/setup'] },
});
```

The setup file installs the stubs described [below](#browser-api-stubs) and unmounts every view after each test. Without it, call `installDomStubs()` and `cleanup()` yourself.

## A complete test

```tsx
// counter.test.tsx
import { describe, expect, it } from 'vitest';
import { defineComponent, useState, type ReactiveProps } from '@surgijs/core';
import { fireEvent, render } from '@surgijs/testing';

const Counter = (props: ReactiveProps<{ label?: string }>) => {
  const [count, setCount] = useState(0);
  return (
    <div>
      <b>{props.label}</b>
      <button onClick={() => setCount((n) => n + 1)}>Add</button>
      <i>{count}</i>
    </div>
  );
};
defineComponent('my-counter', Counter, { label: String });

describe('my-counter', () => {
  it('counts clicks', () => {
    const view = render('my-counter', { props: { label: 'Hits' } });
    fireEvent.click(view.get('button'));
    fireEvent.click(view.get('button'));
    expect(view.get('i').textContent).toBe('2');
    expect(view.text()).toBe('HitsAdd2');
  });
});
```

`view.get('button')` finds the button inside the element's shadow root. `fireEvent.click` flushes, so the next line sees the updated DOM. With the setup file, the view is unmounted after the test.

Other guides that include tests: [routing](./routing#testing-routes) and the [store](./store), which needs no DOM: create the store, call `set` or `refetch` and assert on `store.get()` and `store.status(key)`.

## render

`render(ui, options?)` mounts `ui` in a new `<div>` in `document.body`, flushes, and returns the view.

```tsx
import { render } from '@surgijs/testing';

render(<Counter step={2} />); // JSX: a node, or a function that returns one
render('my-counter', { props: { step: 2 } }); // a tag; props are set before the element connects
render('<my-counter step="2"></my-counter>'); // HTML
```

| Option | Meaning |
| --- | --- |
| `props` | Properties of an element made from a tag name. A name the element lacks becomes an attribute: `true` sets an empty attribute, `false`, `null` and `undefined` set none. |
| `container` | Mount into this element. `unmount()` removes the nodes and leaves the container. |

| Member | Meaning |
| --- | --- |
| `element` | The first element in the container. |
| `query(selector)`, `queryAll(selector)`, `get(selector)` | Match inside open shadow roots as well. `get` throws when nothing matches. |
| `text()` | Text of the container and its shadow roots, without `<style>` and `<script>`. |
| `flush()` | Runs queued effects now. |
| `unmount()` | Disposes the owner of a function view and removes the nodes. |

## fireEvent

`fireEvent(target, type, init?)` dispatches an event that bubbles and crosses shadow roots, then flushes, so the DOM is current when the call returns. It returns `false` when a listener called `preventDefault()`. Events of type `click`, `keydown`, `pointerdown` and the like use the matching event class; an `init` with `detail` creates a `CustomEvent`.

```tsx
const view = render(<Counter />);
fireEvent.click(view.get('button'));
fireEvent.keyDown(view.get('input'), 'Enter');
fireEvent.input(view.get('input'), 'text'); // sets the value, then fires `input`
fireEvent.change(view.get('input[type=checkbox]'), true); // sets `checked`, then fires `change`
fireEvent(view.element, 's-change', { detail: { value: 3 } });
```

## flush and settle

Effects run in a microtask after a signal changes. `flush()` runs them synchronously. `settle()` flushes, waits one microtask and flushes again, for an effect that queues more work as it runs:

```ts
import { flush, settle } from '@surgijs/testing';

setCount(1);
flush();
expect(el.textContent).toBe('1');

await settle();
```

## Browser API stubs

`installDomStubs()` adds what happy-dom lacks and components touch, and returns a function that restores the previous state. An API the environment already has stays as it is, unless `{ force: true }` is passed.

| API | Stub |
| --- | --- |
| `HTMLElement.prototype.attachInternals` | An object with `form`, `states`, `setFormValue` and `setValidity` that keeps the values it receives, so a test can read them. |
| `matchMedia` | Never matches; listeners are no-ops. |
| `ResizeObserver`, `IntersectionObserver` | Observers that never report. |
| `Element.prototype.scrollIntoView` | No-op. |

Layout, focus delegation across shadow roots and `ElementInternals` validation behave differently in real browsers; cover them with a browser test such as Playwright.
