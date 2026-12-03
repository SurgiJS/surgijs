// The part of @testing-library/react that Radix tests use, mounting @surgijs/core output into a container.
// Effects run when `flush` is called, so each render and event flushes the way React's `act` does.
import { createRoot, createSignal, flush } from '@surgijs/core';
import { el, insert, isElement, type Element, type PropsBag } from '@surgijs/core/internal';
import * as dom from '@testing-library/dom';

interface Mounted {
  container: HTMLElement;
  dispose: () => void;
  update?: (next: Element) => boolean;
}

const mounted = new Set<Mounted>();

/**
 * Mounts an element whose props live in signals, so `update` with an element of the same type writes the
 * new props into them: the component does not run again and its nodes stay.
 */
function mountElement(container: HTMLElement, ui: Element): Pick<Mounted, 'dispose' | 'update'> {
  const props: Record<string, [() => unknown, (v: unknown) => void]> = {};
  const bag: PropsBag = {};
  const read = (next: Element, k: string): unknown => (k === 'ref' ? next.props[k] : (next.props[k] as () => unknown)());
  const track = (next: Element): void => {
    for (const k in next.props) {
      if (props[k]) continue;
      props[k] = createSignal<unknown>(undefined) as unknown as [() => unknown, (v: unknown) => void];
      const get = props[k][0];
      bag[k] = k === 'ref' ? (undefined as never) : k === 'children' ? () => (get() as () => unknown)?.() : get;
    }
  };
  const write = (next: Element): void => {
    track(next);
    for (const k in props) {
      const value = k in next.props ? (k === 'children' ? next.props[k] : read(next, k)) : undefined;
      if (k === 'ref') bag[k] = value as never;
      else props[k]![1](() => value);
    }
  };
  track(ui);
  let current = ui;
  const dispose = createRoot((dispose) => {
    for (const k in ui.props) {
      if (k === 'ref') bag[k] = ui.props[k] as never;
      else props[k]![1](() => (k === 'children' ? ui.props[k] : read(ui, k)));
    }
    insert(container, el(ui.type, bag));
    return dispose;
  });
  flush();
  return {
    dispose,
    update(next) {
      if (next.type !== current.type) return false;
      current = next;
      write(next);
      flush();
      return true;
    },
  };
}

function mount(container: HTMLElement, ui: unknown): Pick<Mounted, 'dispose' | 'update'> {
  if (isElement(ui)) return mountElement(container, ui);
  const dispose = createRoot((dispose) => {
    insert(container, ui);
    return dispose;
  });
  flush();
  return { dispose };
}

export function render(ui: unknown) {
  const container = document.body.appendChild(document.createElement('div'));
  const entry: Mounted = { container, ...mount(container, ui) };
  mounted.add(entry);
  return {
    container,
    baseElement: document.body,
    unmount() {
      entry.dispose();
      container.remove();
      mounted.delete(entry);
    },
    rerender(next: unknown) {
      if (isElement(next) && entry.update?.(next)) return;
      entry.dispose();
      container.replaceChildren();
      Object.assign(entry, mount(container, next));
    },
    asFragment: () => document.createRange().createContextualFragment(container.innerHTML),
    ...dom.getQueriesForElement(document.body),
  };
}

export function cleanup(): void {
  for (const entry of mounted) {
    entry.dispose();
    entry.container.remove();
  }
  mounted.clear();
  flush();
}

export function act<T>(fn: () => T): T {
  const result = fn();
  if (result && typeof (result as PromiseLike<unknown>).then === 'function')
    return (result as unknown as Promise<unknown>).then((v) => (flush(), v)) as T;
  flush();
  return result;
}

const flushing = <F extends (...args: any[]) => any>(f: F): F =>
  ((...args: unknown[]) => {
    const result = f(...args);
    flush();
    return result;
  }) as F;

export const fireEvent = Object.assign(
  flushing(dom.fireEvent),
  Object.fromEntries(Object.entries(dom.fireEvent).map(([k, v]) => [k, flushing(v)])),
) as typeof dom.fireEvent;

export type RenderResult = ReturnType<typeof render>;
export const { screen, waitFor, within } = dom;
