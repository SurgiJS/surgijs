// `react-dom/client` for the native bench: `render` mounts the element into a root that `unmount` disposes.
import { createRoot as root, flush } from '@surgijs/core';
import { insert, isElement } from '@surgijs/core/internal';

export function createRoot(host: Element) {
  let dispose: (() => void) | undefined;
  return {
    render(ui: unknown) {
      dispose?.();
      host.replaceChildren();
      dispose = root((d) => {
        insert(host, ui);
        return d;
      });
      flush();
    },
    unmount() {
      dispose?.();
      dispose = undefined;
      host.replaceChildren();
    },
  };
}

export type Root = ReturnType<typeof createRoot>;
export const isEl = isElement;
