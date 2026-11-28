import './hydrate.ts';

type Hydrate = (
  Component: new () => HTMLElement,
  props: Record<string, unknown>,
  slots: Record<string, string>,
  context: { client: string },
) => Promise<void>;

/** Module-private for the same reason as the runtime's `surgijs` policy: it passes any string through. */
let policy: { createHTML(h: string): string } | null | undefined;

/**
 * Slot markup is HTML that Astro rendered on the server. Under `require-trusted-types-for 'script'`
 * it goes through a `surgijs-astro` Trusted Types policy; list that name in the `trusted-types`
 * directive. Without the Trusted Types API, or when `createPolicy` throws, the markup stays a plain
 * string, which the browser accepts only when Trusted Types are not enforced.
 */
function trusted(html: string): string {
  if (policy === undefined) {
    try {
      policy = (globalThis as any).trustedTypes?.createPolicy('surgijs-astro', { createHTML: (h: string) => h }) ?? null;
    } catch {
      policy = null;
    }
  }
  return (policy ? policy.createHTML(html) : html) as string;
}

/**
 * Hydration is the element upgrade: loading the component module defines the custom element, and
 * the element adopts the shadow root the server sent. `client:only` has no server markup, so the
 * element is created here.
 */
export default (island: HTMLElement): Hydrate =>
  async (Component, props, slots) => {
    const rendered = Array.from(island.children).find((c) => c instanceof Component);
    if (rendered) return;

    const host = new Component() as HTMLElement & Record<string, unknown>;
    for (const k in props) {
      if (k in host) host[k] = props[k];
      else host.setAttribute(k, String(props[k]));
    }
    for (const name in slots) {
      if (name === 'default') host.insertAdjacentHTML('beforeend', trusted(slots[name]!));
      else {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = trusted(slots[name]!);
        wrapper.slot = name;
        wrapper.style.display = 'contents';
        host.append(wrapper);
      }
    }
    island.replaceChildren(host);
  };
