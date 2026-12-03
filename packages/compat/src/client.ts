/** `react-dom/client`: `createRoot` and `hydrateRoot`. */
import type { Root } from './fiber.ts';
import { createRootFiber, unmountRoot, updateRoot, type RootOptions } from './reconciler.ts';

export interface ReactRoot {
  render(children: unknown): void;
  unmount(): void;
  _internalRoot: Root | null;
}

function makeRoot(root: Root): ReactRoot {
  return {
    _internalRoot: root,
    render(children: unknown) {
      if (!this._internalRoot) throw new Error('Cannot update an unmounted root.');
      updateRoot(root, children);
    },
    unmount() {
      if (!this._internalRoot) return;
      this._internalRoot = null;
      unmountRoot(root);
    },
  };
}

const roots = new WeakMap<object, ReactRoot>();

export function createRoot(container: Element | DocumentFragment, options?: RootOptions): ReactRoot {
  if (!container || (container.nodeType !== 1 && container.nodeType !== 9 && container.nodeType !== 11)) throw new Error('Target container is not a DOM element.');
  const r = makeRoot(createRootFiber(container, options));
  roots.set(container, r);
  return r;
}

export function hydrateRoot(container: Element | Document, children: unknown, options?: RootOptions): ReactRoot {
  const r = makeRoot(createRootFiber(container, options, true));
  roots.set(container, r);
  updateRoot(r._internalRoot!, children);
  return r;
}

export const version = '19.3.0';
