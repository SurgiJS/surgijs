type Target = Record<string, unknown>;

/** The part of `ElementInternals` that components use in tests; values are readable for assertions. */
export interface FakeInternals {
  form: HTMLFormElement | null;
  value: unknown;
  flags?: ValidityStateFlags;
  message?: string;
  states: Set<string>;
  setFormValue(value: unknown): void;
  setValidity(flags?: ValidityStateFlags, message?: string): void;
}

export interface StubOptions {
  /** Replace an API even when the environment has one. */
  force?: boolean;
}

interface Slot {
  /** The property before any stub was installed on it. */
  base: PropertyDescriptor | undefined;
  /** Live installations, oldest first; the last one is in effect. */
  stack: { value: unknown }[];
}

/** Live installations per object and property. */
const installed = new WeakMap<object, Map<string, Slot>>();

class FakeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): unknown[] {
    return [];
  }
}

function fakeInternals(host: HTMLElement): FakeInternals {
  return {
    get form() {
      return host.closest('form');
    },
    value: null,
    states: new Set(),
    setFormValue(value) {
      this.value = value;
    },
    setValidity(flags, message) {
      this.flags = flags;
      this.message = message;
    },
  };
}

/**
 * Adds the browser APIs that happy-dom lacks and components touch: `attachInternals`, `matchMedia`,
 * `ResizeObserver`, `IntersectionObserver` and `scrollIntoView`. An API the environment already has is left
 * alone unless `force` is set. Returns a function that restores what it replaced.
 */
export function installDomStubs({ force = false }: StubOptions = {}): () => void {
  const undo: (() => void)[] = [];
  const restore = (): void => {
    for (const fn of undo.reverse()) fn();
    undo.length = 0;
  };
  const define = (target: Target, key: string, value: unknown): void => {
    if (!force && target[key] !== undefined) return;
    let slots = installed.get(target);
    if (!slots) installed.set(target, (slots = new Map()));
    let slot = slots.get(key);
    if (!slot) slots.set(key, (slot = { base: Object.getOwnPropertyDescriptor(target, key), stack: [] }));
    const entry = { value };
    slot.stack.push(entry);
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
    // Undoing an installation that is not in effect only forgets it. Undoing the one in effect brings back the
    // installation under it, or the original property, so installations can be undone in any order.
    undo.push(() => {
      const i = slot.stack.indexOf(entry);
      if (i < 0) return;
      const active = i === slot.stack.length - 1 && Object.getOwnPropertyDescriptor(target, key)?.value === value;
      slot.stack.splice(i, 1);
      if (slot.stack.length === 0) slots.delete(key);
      if (!active) return;
      const next = slot.stack.at(-1);
      if (next) Object.defineProperty(target, key, { value: next.value, configurable: true, writable: true });
      else if (slot.base) Object.defineProperty(target, key, slot.base);
      else delete target[key];
    });
  };

  try {
    define(HTMLElement.prototype as unknown as Target, 'attachInternals', function (this: HTMLElement) {
      return fakeInternals(this);
    });
    define(Element.prototype as unknown as Target, 'scrollIntoView', () => {});
    define(globalThis as unknown as Target, 'ResizeObserver', FakeObserver);
    define(globalThis as unknown as Target, 'IntersectionObserver', FakeObserver);
    define(globalThis as unknown as Target, 'matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }));
  } catch (error) {
    restore();
    throw error;
  }
  return restore;
}
