export const ELEMENT = Symbol.for('react.transitional.element');
export const LEGACY_ELEMENT = Symbol.for('react.element');
export const PORTAL = Symbol.for('react.portal');
export const FRAGMENT = Symbol.for('react.fragment');
export const STRICT_MODE = Symbol.for('react.strict_mode');
export const PROFILER = Symbol.for('react.profiler');
export const CONTEXT = Symbol.for('react.context');
export const CONSUMER = Symbol.for('react.consumer');
export const FORWARD_REF = Symbol.for('react.forward_ref');
export const SUSPENSE = Symbol.for('react.suspense');
export const SUSPENSE_LIST = Symbol.for('react.suspense_list');
export const MEMO = Symbol.for('react.memo');
export const LAZY = Symbol.for('react.lazy');
export const ACTIVITY = Symbol.for('react.activity');
/** Element type of a subtree the compiler turned into a cloned template. */
export const STATIC = Symbol.for('surgijs.static');

export interface ReactElement {
  $$typeof: symbol;
  type: any;
  key: string | null;
  ref: any;
  props: any;
  _owner: null;
  _store: Record<string, unknown>;
}

export interface Thenable<T = unknown> extends PromiseLike<T> {
  status?: 'pending' | 'fulfilled' | 'rejected';
  value?: T;
  reason?: unknown;
}

export const hasOwn = (o: object, k: PropertyKey): boolean => Object.prototype.hasOwnProperty.call(o, k);

export const isThenable = (v: unknown): v is Thenable =>
  v !== null && (typeof v === 'object' || typeof v === 'function') && typeof (v as { then?: unknown }).then === 'function';

export function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!hasOwn(b, k) || !Object.is(a[k], b[k])) return false;
  return true;
}

/** Tracks a thenable the way React does, so `status`/`value` can be read synchronously once it settles. */
export function trackThenable<T>(t: Thenable<T>): void {
  if (t.status) return;
  t.status = 'pending';
  t.then(
    (v) => {
      if (t.status === 'pending') {
        t.status = 'fulfilled';
        t.value = v;
      }
    },
    (e) => {
      if (t.status === 'pending') {
        t.status = 'rejected';
        t.reason = e;
      }
    },
  );
}

/** Component types that are objects or symbols at runtime, typed as callable so JSX accepts them. */
export interface ExoticComponent<P = {}> {
  (props: P): ReactElement | null;
  readonly $$typeof: symbol;
}
