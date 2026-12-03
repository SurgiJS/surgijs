// The part of @testing-library/react that Radix tests use, mounting @surgijs/core output into a container.
import { createRoot } from '@surgijs/core';
import { insert } from '@surgijs/core/internal';
import { fireEvent, getQueriesForElement, screen } from '@testing-library/dom';

interface Mounted {
  container: HTMLElement;
  dispose: () => void;
}

const mounted = new Set<Mounted>();

function mount(container: HTMLElement, ui: unknown): () => void {
  return createRoot((dispose) => {
    insert(container, ui);
    return dispose;
  });
}

export function render(ui: unknown) {
  const container = document.body.appendChild(document.createElement('div'));
  const entry: Mounted = { container, dispose: mount(container, ui) };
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
      entry.dispose();
      container.replaceChildren();
      entry.dispose = mount(container, next);
    },
    asFragment: () => document.createRange().createContextualFragment(container.innerHTML),
    ...getQueriesForElement(document.body),
  };
}

export function cleanup(): void {
  for (const entry of mounted) {
    entry.dispose();
    entry.container.remove();
  }
  mounted.clear();
}

export type RenderResult = ReturnType<typeof render>;
export { fireEvent, screen };
