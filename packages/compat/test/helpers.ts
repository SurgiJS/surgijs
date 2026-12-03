import { act } from '../src/index.ts';
import { createRoot, type ReactRoot as Root } from '../src/client.ts';

export interface Rendered {
  container: HTMLElement;
  root: Root;
  rerender(ui: unknown): void;
  unmount(): void;
}

const mounted: Rendered[] = [];

export function render(ui: unknown): Rendered {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  act(() => root.render(ui));
  const r: Rendered = {
    container,
    root,
    rerender: (next) => act(() => root.render(next)),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
  mounted.push(r);
  return r;
}

export function cleanup(): void {
  for (const r of mounted.splice(0)) r.unmount();
}

export const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
