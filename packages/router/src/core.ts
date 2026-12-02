import { createContext, createMemo, createRoot, createSignal, getOwner, onCleanup, untrack, useContext, type Accessor, type JSX } from '@surgijs/core';
import type { Guard, LeaveGuard, Match, Router, RouterState, UrlOptions } from './index';
import type { AnyRoute, RouteParams, RouteQuery } from './routes';
import { deepEqual } from './util';

const RouterContext = createContext<Router | null>(null);
/** The depth of the next `Outlet`: 0 outside any routed component. */
const LevelContext = createContext(0);

/** The router a `RouterProvider` above provides. */
export function useRouter(): Router {
  const router = useContext(RouterContext)();
  if (!router) throw new Error('@surgijs/router: no router; render inside <RouterProvider router={router}>');
  return router;
}

/**
 * A router selector as a `@surgijs/core` signal. The subscription ends with the current owner, for
 * example the component that called it.
 */
export function fromRouter<T>(router: Router, selector: (state: RouterState) => T, equals: (a: T, b: T) => boolean = deepEqual): Accessor<T> {
  const [value, setValue] = createSignal<T>(router.get(selector));
  const stop = router.subscribe(selector, (next) => setValue(() => next), { equals });
  if (getOwner()) onCleanup(stop);
  return value;
}

export interface RouterProviderProps {
  router: Router;
  /** What to render; the routes by default. */
  children?: JSX.Element | (() => JSX.Element);
}

/** Puts `router` on context for `Outlet` and the hooks. Without children it renders the matched routes. */
export function RouterProvider(props: RouterProviderProps): JSX.Element {
  return RouterContext.Provider({ value: props.router, children: props.children ?? (() => Outlet({})) });
}

export interface OutletProps {
  /** Rendered when no route matches at this depth. */
  fallback?: JSX.Element | (() => JSX.Element);
}

const NONE = Symbol('none');

/**
 * Renders the route at this depth: the component of the matched route, below the layouts of its
 * parents. A failed `load` or `lazy` renders the `errorComponent` of the nearest route that has
 * one, with an `error` prop; without any, the error is thrown to the nearest `ErrorBoundary`.
 */
export function Outlet(props: OutletProps = {}): JSX.Element {
  const router = useRouter();
  const level = useContext(LevelContext)();
  const route = fromRouter(router, (s) => s.matches[level]?.route ?? null, Object.is);
  const failure = fromRouter(router, (s) => (s.error && s.error.at === level ? s.error : null), Object.is);
  let dispose: (() => void) | undefined;
  let current: unknown = NONE;
  let last: unknown;
  onCleanup(() => dispose?.());
  return createMemo(() => {
    const rec = route();
    const err = failure();
    const key = err ?? rec;
    if (key === current) return last;
    current = key;
    dispose?.();
    last = createRoot((d) => {
      dispose = d;
      return untrack(() => {
        if (!rec) return typeof props.fallback === 'function' ? (props.fallback as () => JSX.Element)() : props.fallback;
        if (err && !rec.errorComponent) throw err.error;
        const component = (err ? rec.errorComponent : rec.component) as ((p: object) => JSX.Element) | undefined;
        return LevelContext.Provider({
          value: level + 1,
          children: () => (typeof component === 'function' ? component(err ? { error: err.error } : {}) : Outlet({})),
        });
      });
    });
    return last;
  }) as unknown as JSX.Element;
}

/** The current location: `url`, `path`, `search` and `hash`. */
export function useLocation(): Accessor<{ url: string; path: string; search: string; hash: string }> {
  return fromRouter(useRouter(), (s) => ({ url: s.url, path: s.path, search: s.search, hash: s.hash }));
}

/** The path parameters of the current location; pass the route for their types. */
export function useParams<R extends AnyRoute = AnyRoute>(_route?: R): Accessor<RouteParams<R>> {
  return fromRouter(useRouter(), (s) => s.params as RouteParams<R>);
}

/** The validated query of the current location; pass the route for its type. */
export function useQuery<R extends AnyRoute = AnyRoute>(_route?: R): Accessor<RouteQuery<R>> {
  return fromRouter(useRouter(), (s) => s.query as RouteQuery<R>);
}

/** The match at the depth of the component that calls it (the leaf outside routed components). */
export function useMatch(): Accessor<Match | undefined> {
  const level = depth();
  return fromRouter(
    useRouter(),
    (s) => s.matches[level < 0 ? s.matches.length - 1 : level],
    (a, b) => a?.route === b?.route && a?.params === b?.params,
  );
}

/** What `load` returned for the route of the component that calls it. */
export function useLoaderData<T = unknown>(): Accessor<T | undefined> {
  const level = depth();
  return fromRouter(useRouter(), (s) => s.data[level < 0 ? s.data.length - 1 : level] as T | undefined);
}

/** Whether a navigation is waiting for `lazy`, `load` or a guard. */
export function useIsPending(): Accessor<boolean> {
  return fromRouter(useRouter(), (s) => s.isPending);
}

/** Whether the current path is `to` or below it (`exact`: is `to`). */
export function useIsActive(to: string | AnyRoute, options?: { exact?: boolean; params?: Record<string, unknown> }): Accessor<boolean> {
  const router = useRouter();
  return fromRouter(router, () => router.isActive(to, options));
}

/** The `href` of a target, for an `<a>`: relative targets resolve against the location they are read at. */
export function useHref(to: string | AnyRoute, options?: UrlOptions & { params?: Record<string, unknown> }): Accessor<string> {
  const router = useRouter();
  return fromRouter(router, () => router.href(to as never, options as never));
}

/** Registers a leave guard for the lifetime of the component. */
export function useBeforeLeave(guard: LeaveGuard): void {
  const stop = useRouter().beforeLeave(guard);
  if (getOwner()) onCleanup(stop);
}

/** Registers a navigation guard for the lifetime of the component. */
export function useBeforeEach(guard: Guard): void {
  const stop = useRouter().beforeEach(guard);
  if (getOwner()) onCleanup(stop);
}

function depth(): number {
  return useContext(LevelContext)() - 1;
}

/**
 * The client entry of a server-rendered app. It waits for the first navigation, which reuses the
 * server's data, turns hydration on and loads the module that defines the components, so they adopt
 * the server markup. `app` is a dynamic import, for the components must not run before hydration is on.
 *
 * ```ts
 * const router = createRouter({ routes, store, snapshot: readSnapshot() });
 * await hydrateApp({ router, app: () => import('./app') });
 * ```
 */
export async function hydrateApp(options: { router: Router; app: () => unknown }): Promise<void> {
  await options.router.ready();
  const { enableHydration } = await import('@surgijs/core/hydrate');
  enableHydration();
  await options.app();
}
