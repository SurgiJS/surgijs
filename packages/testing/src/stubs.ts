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
  const restore: (() => void)[] = [];
  const define = (target: Target, key: string, value: unknown): void => {
    const own = Object.getOwnPropertyDescriptor(target, key);
    if (!force && target[key] !== undefined) return;
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
    restore.push(() => (own ? Object.defineProperty(target, key, own) : delete target[key]));
  };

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

  return () => restore.reverse().forEach((fn) => fn());
}
