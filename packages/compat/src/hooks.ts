import { COMMIT, DIRTY, MOUNTED, RERENDER, type Fiber } from './fiber.ts';
import { readContext, renderingFiber, scheduleFiber, setRenderingFiber } from './reconciler.ts';
import { CONTEXT, isThenable, trackThenable, type Thenable } from './shared.ts';

export const STATE = 1;
export const EFFECT = 2;
export const REF = 3;
export const MEMO = 4;
export const ID = 5;
export const STORE = 6;
export const EVENT = 7;

export const INSERTION = 1;
export const LAYOUT = 2;
export const PASSIVE = 4;

export interface EffectHook {
  k: typeof EFFECT;
  tag: number;
  create: () => unknown;
  destroy: (() => void) | undefined;
  deps: readonly unknown[] | null | undefined;
  pending: boolean;
}

interface Update {
  action: unknown;
  eager?: { v: unknown };
}

interface StateHook {
  k: typeof STATE;
  s: unknown;
  q: Update[];
  r: (s: any, a: any) => any;
  set: (a: unknown) => void;
}

/** Server and client renders set this to swap how hooks behave. */
export interface Dispatcher {
  useId(f: Fiber): string;
  server: boolean;
}

let hookIndex = 0;
let clientIds = 0;

export let serverDispatcher: Dispatcher | null = null;
export function setServerDispatcher(d: Dispatcher | null): void {
  serverDispatcher = d;
}

export function renderWithHooks(f: Fiber, Component: (p: any, s: any) => any, props: any, second: any): any {
  const prevFiber = renderingFiber;
  const prevIndex = hookIndex;
  setRenderingFiber(f);
  f.hooks ??= [];
  let out;
  try {
    let n = 0;
    do {
      f.flags &= ~RERENDER;
      hookIndex = 0;
      out = Component(props, second);
      if (++n > 25) throw new Error('Too many re-renders. React limits the number of renders to prevent an infinite loop.');
    } while (f.flags & RERENDER);
  } finally {
    setRenderingFiber(prevFiber);
    hookIndex = prevIndex;
  }
  return out;
}

function current(): Fiber {
  const f = renderingFiber;
  if (!f) {
    throw new Error(
      'Invalid hook call. Hooks can only be called inside of the body of a function component. This could happen for one of the following reasons:\n1. You might have mismatching versions of React and the renderer (such as React DOM)\n2. You might be breaking the Rules of Hooks\n3. You might have more than one copy of React in the same app',
    );
  }
  return f;
}

const depsEqual = (a: readonly unknown[] | null | undefined, b: readonly unknown[] | null | undefined): boolean => {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
};

const basicReducer = (s: unknown, a: unknown): unknown => (typeof a === 'function' ? a(s) : a);

function dispatch(f: Fiber, hook: StateHook, action: unknown, eager: boolean): void {
  if (!(f.flags & MOUNTED) || (serverDispatcher && serverDispatcher.server)) return;
  if (f === renderingFiber) {
    hook.q.push({ action });
    f.flags |= RERENDER;
    return;
  }
  if (eager && hook.q.length === 0 && !(f.flags & DIRTY)) {
    let v: unknown;
    try {
      v = hook.r(hook.s, action);
    } catch {
      hook.q.push({ action });
      scheduleFiber(f);
      return;
    }
    if (Object.is(v, hook.s)) return;
    hook.q.push({ action, eager: { v } });
  } else hook.q.push({ action });
  scheduleFiber(f);
}

function stateHook(reducer: (s: any, a: any) => any, init: unknown, eager: boolean): [any, (a: unknown) => void] {
  const f = current();
  const i = hookIndex++;
  let h = f.hooks![i] as StateHook | undefined;
  if (!h) {
    const hook: StateHook = { k: STATE, s: init, q: [], r: reducer, set: null! };
    hook.set = (a: unknown) => dispatch(f, hook, a, eager);
    f.hooks![i] = h = hook;
    return [hook.s, hook.set];
  }
  h.r = reducer;
  if (h.q.length) {
    let s = h.s;
    const q = h.q;
    h.q = [];
    for (const u of q) s = u.eager && q[0] === u ? u.eager.v : reducer(s, u.action);
    h.s = s;
  }
  return [h.s, h.set];
}

export function useState<S>(init: S | (() => S)): [S, (a: S | ((s: S) => S)) => void] {
  const f = current();
  const exists = f.hooks![hookIndex] !== undefined;
  return stateHook(basicReducer, exists ? undefined : typeof init === 'function' ? (init as () => S)() : init, true);
}

export function useReducer<S, A, I>(reducer: (s: S, a: A) => S, initArg: I, init?: (i: I) => S): [S, (a: A) => void] {
  const f = current();
  const exists = f.hooks![hookIndex] !== undefined;
  return stateHook(reducer, exists ? undefined : init ? init(initArg) : initArg, false);
}

function effect(tag: number, create: () => unknown, deps: readonly unknown[] | null | undefined): void {
  const f = current();
  const i = hookIndex++;
  if (serverDispatcher?.server) return;
  let h = f.hooks![i] as EffectHook | undefined;
  if (!h) {
    f.hooks![i] = h = { k: EFFECT, tag, create, destroy: undefined, deps, pending: true };
  } else if (deps == null || !depsEqual(h.deps, deps)) {
    h.create = create;
    h.deps = deps;
    h.pending = true;
  }
  if (h.pending) f.flags |= COMMIT;
}

export const useEffect = (create: () => unknown, deps?: readonly unknown[] | null): void => effect(PASSIVE, create, deps);
export const useLayoutEffect = (create: () => unknown, deps?: readonly unknown[] | null): void => effect(LAYOUT, create, deps);
export const useInsertionEffect = (create: () => unknown, deps?: readonly unknown[] | null): void => effect(INSERTION, create, deps);

export function useRef<T>(init?: T): { current: T } {
  const f = current();
  const i = hookIndex++;
  let h = f.hooks![i];
  if (!h) f.hooks![i] = h = { k: REF, current: init };
  return h;
}

export function useMemo<T>(fn: () => T, deps: readonly unknown[] | null | undefined): T {
  const f = current();
  const i = hookIndex++;
  const h = f.hooks![i];
  if (h && deps != null && depsEqual(h.deps, deps)) return h.v;
  const v = fn();
  f.hooks![i] = { k: MEMO, v, deps };
  return v;
}

export function useCallback<T>(fn: T, deps: readonly unknown[] | null | undefined): T {
  const f = current();
  const i = hookIndex++;
  const h = f.hooks![i];
  if (h && deps != null && depsEqual(h.deps, deps)) return h.v;
  f.hooks![i] = { k: MEMO, v: fn, deps };
  return fn;
}

export function useContext<T>(ctx: { _currentValue: T }): T {
  const f = renderingFiber;
  if (serverDispatcher?.server || !f) return readServerOrDefault(ctx);
  return readContext(f, ctx);
}

/** Server rendering keeps provider values on the context object itself. */
function readServerOrDefault<T>(ctx: { _currentValue: T }): T {
  return ctx._currentValue;
}

export function use<T>(usable: PromiseLike<T> | { _currentValue: T }): T {
  if (isThenable(usable)) {
    const t = usable as Thenable<T>;
    trackThenable(t);
    if (t.status === 'fulfilled') return t.value as T;
    if (t.status === 'rejected') throw t.reason;
    throw t;
  }
  if (usable && (usable as any).$$typeof === CONTEXT) return useContext(usable as { _currentValue: T });
  throw new Error('An unsupported type was passed to use(): ' + String(usable));
}

export function useId(): string {
  const f = current();
  const i = hookIndex++;
  let h = f.hooks![i];
  if (!h) {
    const root = f.root;
    const id = serverDispatcher
      ? serverDispatcher.useId(f)
      : root.hydrating
        ? '_' + root.idPrefix + 'R_' + (root.hydrationIds = (root.hydrationIds ?? -1) + 1).toString(32) + '_'
        : '_' + root.idPrefix + 'r_' + (clientIds++).toString(32) + '_';
    f.hooks![i] = h = { k: ID, id };
  }
  return h.id;
}

export function useSyncExternalStore<T>(subscribe: (cb: () => void) => () => void, getSnapshot: () => T, getServerSnapshot?: () => T): T {
  const f = current();
  if (serverDispatcher?.server) {
    hookIndex += 2;
    return (getServerSnapshot ?? getSnapshot)();
  }
  const value = getSnapshot();
  const i = hookIndex++;
  let h = f.hooks![i];
  if (!h) f.hooks![i] = h = { k: STORE, v: value, get: getSnapshot };
  h.v = value;
  h.get = getSnapshot;
  effect(
    PASSIVE,
    () => {
      const check = (): void => {
        let changed: boolean;
        try {
          changed = !Object.is(h.v, h.get());
        } catch {
          changed = true;
        }
        if (changed) scheduleFiber(f, true);
      };
      check();
      return subscribe(check);
    },
    [subscribe],
  );
  return value;
}

export function useImperativeHandle<T>(ref: any, create: () => T, deps?: readonly unknown[] | null): void {
  effect(
    LAYOUT,
    () => {
      const inst = create();
      if (typeof ref === 'function') {
        const c = ref(inst);
        return typeof c === 'function' ? c : () => ref(null);
      }
      if (ref != null) {
        ref.current = inst;
        return () => {
          ref.current = null;
        };
      }
      return undefined;
    },
    deps != null ? [...deps, ref] : null,
  );
}

export function useEffectEvent<T extends (...args: any[]) => any>(fn: T): T {
  const f = current();
  const i = hookIndex++;
  let h = f.hooks![i];
  if (!h) {
    const hook = { k: EVENT, fn, call: ((...args: any[]) => hook.fn(...args)) as T };
    f.hooks![i] = h = hook;
  }
  h.fn = fn;
  return h.call;
}

export function useDebugValue(): void {}

export function useDeferredValue<T>(value: T): T {
  return value;
}

export function startTransition(fn: () => unknown): void {
  const r = fn();
  if (isThenable(r)) r.then(undefined, () => {});
}

export function useTransition(): [boolean, (fn: () => unknown) => void] {
  return [false, startTransition];
}

export function useOptimistic<S, A>(passthrough: S, reducer?: (s: S, a: A) => S): [S, (a: A) => void] {
  const [state, setState] = useState<{ base: S; value: S }>({ base: passthrough, value: passthrough });
  const value = Object.is(state.base, passthrough) ? state.value : passthrough;
  return [value, (a: A) => setState((s) => ({ base: passthrough, value: reducer ? reducer(s.value, a) : (a as unknown as S) }))];
}

export function useActionState<S, P>(action: (s: S, p: P) => S | Promise<S>, initial: S): [S, (p: P) => void, boolean] {
  const [state, setState] = useState(initial);
  const [pending, setPending] = useState(false);
  const run = (p: P): void => {
    const r = action(state, p);
    if (isThenable(r)) {
      setPending(true);
      (r as unknown as Promise<S>).then((v) => {
        setState(v);
        setPending(false);
      });
    } else setState(r as S);
  };
  return [state, run, pending];
}
