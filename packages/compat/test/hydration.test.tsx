import { afterEach, expect, it } from 'vitest';
import { act, Suspense, useEffect, useState } from '../src/index.ts';
import { createPortal } from '../src/dom.ts';
import { hydrateRoot } from '../src/client.ts';
import { renderToString } from '../src/server.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

function hydrate(ui: unknown): HTMLElement {
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(ui);
  return container;
}

it('adopts the server nodes in order', async () => {
  const ui = (
    <div id="root">
      <span>one</span>
      <p>two</p>
    </div>
  );
  const container = hydrate(ui);
  const span = container.querySelector('span');
  await act(async () => {
    hydrateRoot(container, ui);
  });
  expect(container.innerHTML).toBe('<div id="root"><span>one</span><p>two</p></div>');
  expect(container.querySelector('span')).toBe(span);
});

it('keeps the fallback of a pending boundary next to a portal that mounts later', async () => {
  function Deferred(): null {
    throw new Promise(() => {});
  }
  function Later() {
    const [target, setTarget] = useState<HTMLElement | null>(null);
    useEffect(() => setTarget(document.body), []);
    return target ? createPortal(<b id="portal">portal</b>, target) : null;
  }
  const ui = (
    <div>
      <Suspense fallback={<span id="fallback">loading</span>}>
        <Deferred />
      </Suspense>
      <Later />
      <p>after</p>
    </div>
  );
  const container = hydrate(ui);
  const fallback = container.querySelector('#fallback');
  await act(async () => {
    hydrateRoot(container, ui);
  });
  expect(container.querySelector('#fallback')).toBe(fallback);
  expect(container.querySelector('p')?.textContent).toBe('after');
  expect(document.getElementById('portal')).not.toBeNull();
});

it('gives hydrated useId values that match the server', async () => {
  const { useId } = await import('../src/index.ts');
  function Field() {
    const id = useId();
    return <label htmlFor={id}>name</label>;
  }
  const ui = (
    <form>
      <Field />
      <Field />
    </form>
  );
  const container = hydrate(ui);
  const before = container.innerHTML;
  await act(async () => {
    hydrateRoot(container, ui);
  });
  expect(container.innerHTML).toBe(before);
});
