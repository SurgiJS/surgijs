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

/** Deep equality for revived props: primitives, plain objects, arrays, `Map`, `Set`, `Date`, `RegExp`, `URL` and typed arrays. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || a.constructor !== b.constructor) return false;
  if (a instanceof Map || a instanceof Set) return same([...a], [...(b as typeof a)]);
  if (a instanceof Date) return +a === +(b as Date);
  if (a instanceof RegExp || a instanceof URL) return String(a) === String(b);
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => Object.hasOwn(y, k) && same(x[k], y[k]));
}

/** An attribute value for a prop that has no property: JSON for objects, which a `BigInt` inside would make throw. */
function serialize(value: object): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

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
  else host.setAttribute(kebab(name), value === true ? '' : typeof value === 'object' ? serialize(value) : String(value));
}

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
 * element is created here. Astro calls this again with the revived props whenever the island's
 * `props` attribute changes, and the element receives the difference.
 */
export default (island: HTMLElement): Hydrate =>
  async (Component, props, slots) => {
    const rendered = Array.from(island.children).find((c) => c instanceof Component) as Host | undefined;
    const last = received.get(island);

    if (rendered) {
      if (last) {
        for (const k in last) if (!(k in props)) assign(rendered, k, undefined);
        for (const k in props) if (!(k in last) || !same(last[k], props[k])) assign(rendered, k, props[k]);
      }
      received.set(island, props);
      return;
    }

    const host = new Component() as Host;
    for (const k in props) assign(host, k, props[k]);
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
    received.set(island, props);
  };
