import './hydrate.ts';

type Hydrate = (
  Component: new () => HTMLElement,
  props: Record<string, unknown>,
  slots: Record<string, string>,
  context: { client: string },
) => Promise<void>;

type Host = HTMLElement & Record<string, unknown>;

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const camel = (s: string): string => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The props an island received last, so a later call applies only what changed. */
const received = new WeakMap<HTMLElement, Record<string, unknown>>();

const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

/**
 * Sets a prop the way the element reads it: through its property when it has one, otherwise as an
 * attribute. An `undefined` value clears a component prop and removes any other attribute, so
 * native properties such as `title` do not receive the string "undefined".
 */
function assign(host: Host, name: string, value: unknown): void {
  const prop = camel(name);
  const observed = (host.constructor as { observedAttributes?: string[] }).observedAttributes;
  if (prop in host && (value !== undefined || observed?.includes(kebab(name)))) host[prop] = value;
  else if (value == null || value === false) host.removeAttribute(kebab(name));
  else host.setAttribute(kebab(name), value === true ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));
}

/**
 * Hydration is the element upgrade: loading the component module defines the custom element, and
 * the element adopts the shadow root the server sent. `client:only` has no server markup, so the
 * element is created here. Astro calls this again with the revived props whenever the island's
 * `props` attribute changes, and the element receives the difference.
 */
export default (island: HTMLElement): Hydrate =>
  async (Component, props, slots) => {
    const rendered = Array.from(island.children).find((c) => c instanceof Component) as Host | undefined;
    const last = received.get(island);
    received.set(island, props);

    if (rendered) {
      if (!last) return;
      for (const k in last) if (!(k in props)) assign(rendered, k, undefined);
      for (const k in props) if (!(k in last) || !same(last[k], props[k])) assign(rendered, k, props[k]);
      return;
    }

    const host = new Component() as Host;
    for (const k in props) assign(host, k, props[k]);
    for (const name in slots) {
      if (name === 'default') host.insertAdjacentHTML('beforeend', slots[name]!);
      else {
        const wrapper = Object.assign(document.createElement('div'), { innerHTML: slots[name]! });
        wrapper.slot = name;
        wrapper.style.display = 'contents';
        host.append(wrapper);
      }
    }
    island.replaceChildren(host);
  };
