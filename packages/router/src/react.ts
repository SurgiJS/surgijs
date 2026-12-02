import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { isNativeAnchor, isPlainClick } from './links';
import type { LeaveGuard, Router, RouterState, UrlOptions } from './router';
import type { AnyRoute, Match, RouteArgs, RouteParams, RouteQuery } from './routes';
import { deepEqual } from './util';

const RouterContext = createContext<Router | null>(null);
/** The depth of the next `Outlet`. */
const LevelContext = createContext(0);

export interface RouterProviderProps {
  router: Router;
  /** What to render; the routes by default. */
  children?: ReactNode;
}

/** Puts `router` on context for `Outlet`, `Link` and the hooks. Without children it renders the matched routes. */
export function RouterProvider(props: RouterProviderProps): ReactElement {
  return createElement(RouterContext.Provider, { value: props.router }, props.children ?? createElement(Outlet));
}

/** The router a `RouterProvider` above provides. */
export function useRouter(): Router {
  const router = useContext(RouterContext);
  if (!router) throw new Error('@surgijs/router: no router; render inside <RouterProvider router={router}>');
  return router;
}

/**
 * A router selector as a value that re-renders the component when it changes (deep equality by
 * default). The selector may be an inline function.
 */
export function useRouterState<T>(selector: (state: RouterState) => T, equals: (a: T, b: T) => boolean = deepEqual): T {
  const router = useRouter();
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const equalsRef = useRef(equals);
  equalsRef.current = equals;
  const cache = useRef<{ state: RouterState; selector: (state: RouterState) => T; value: T } | null>(null);
  const subscribe = useCallback((onChange: () => void) => router.subscribe((s) => s, onChange, { equals: Object.is }), [router]);
  const getSnapshot = (): T => {
    const state = router.get();
    const last = cache.current;
    if (last && last.state === state && last.selector === selectorRef.current) return last.value;
    const next = selectorRef.current(state);
    const value = last && equalsRef.current(last.value, next) ? last.value : next;
    cache.current = { state, selector: selectorRef.current, value };
    return value;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export interface OutletProps {
  /** Rendered when no route matches at this depth. */
  fallback?: ReactNode;
}

/**
 * Renders the route at this depth: the component of the matched route, below the layouts of its
 * parents. A failed `load` or `lazy` renders the `errorComponent` of the nearest route that has one,
 * with an `error` prop; without any, the error is thrown to the nearest error boundary.
 */
export function Outlet(props: OutletProps = {}): ReactElement | null {
  const level = useContext(LevelContext);
  const route = useRouterState((s) => s.matches[level]?.route ?? null, Object.is);
  const failure = useRouterState((s) => (s.error && s.error.at === level ? s.error : null), Object.is);
  if (!route) return props.fallback === undefined ? null : (props.fallback as ReactElement);
  if (failure && !route.errorComponent) throw failure.error;
  const component = (failure ? route.errorComponent : route.component) as ((p: any) => ReactNode) | undefined;
  return createElement(
    LevelContext.Provider,
    { value: level + 1 },
    component ? createElement(component as never, failure ? { error: failure.error } : null) : createElement(Outlet),
  );
}

export function useNavigate(): Router['navigate'] {
  return useRouter().navigate;
}

/** The current location: `url`, `path`, `search` and `hash`. */
export function useLocation(): { url: string; path: string; search: string; hash: string } {
  return useRouterState((s) => ({ url: s.url, path: s.path, search: s.search, hash: s.hash }));
}

/** The path parameters of the current location; pass the route for their types. */
export function useParams<R extends AnyRoute = AnyRoute>(_route?: R): RouteParams<R> {
  return useRouterState((s) => s.params as RouteParams<R>);
}

/** The validated query of the current location; pass the route for its type. */
export function useQuery<R extends AnyRoute = AnyRoute>(_route?: R): RouteQuery<R> {
  return useRouterState((s) => s.query as RouteQuery<R>);
}

/** `[query, setQuery]`: `setQuery` merges a patch into the query (`undefined` removes a key). */
export function useSearch<R extends AnyRoute = AnyRoute>(route?: R): [RouteQuery<R>, Router['setQuery']] {
  const router = useRouter();
  return [useQuery(route), router.setQuery];
}

/** The match at the depth of the component that calls it (the leaf outside routed components). */
export function useMatch(): Match | undefined {
  const level = useContext(LevelContext) - 1;
  return useRouterState(
    (s) => s.matches[level < 0 ? s.matches.length - 1 : level],
    (a, b) => a?.route === b?.route && a?.params === b?.params,
  );
}

/** What `load` returned for the route of the component that calls it. */
export function useLoaderData<T = unknown>(): T | undefined {
  const level = useContext(LevelContext) - 1;
  return useRouterState((s) => s.data[level < 0 ? s.data.length - 1 : level] as T | undefined);
}

/** Whether a navigation is waiting for `lazy`, `load` or a guard. */
export function useIsPending(): boolean {
  return useRouterState((s) => s.isPending);
}

/** Whether the current path is `to` or below it (`exact`: is `to`). */
export function useIsActive(to: string | AnyRoute, options?: { exact?: boolean; params?: Record<string, unknown> }): boolean {
  const router = useRouter();
  return useRouterState(() => router.isActive(to, options));
}

/** Registers a leave guard while the component is mounted. */
export function useBeforeLeave(guard: LeaveGuard): void {
  const router = useRouter();
  const ref = useRef(guard);
  ref.current = guard;
  useEffect(() => router.beforeLeave((ctx) => ref.current(ctx)), [router]);
}

type Anchor = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>;

interface LinkCommon extends Anchor {
  replace?: boolean;
  state?: unknown;
  /** Class added while the current path is the target or below it. */
  activeClass?: string;
  /** With `activeClass`: only for the target itself. */
  exact?: boolean;
  /** Load the `lazy` components of the target when the pointer or focus gets to the link. */
  prefetch?: boolean;
}

export type LinkProps<T extends string | AnyRoute = string> = LinkCommon &
  (T extends AnyRoute ? { to: T } & RouteArgs<T> : { to: T; params?: Record<string, unknown> } & UrlOptions);

/**
 * An `<a>` that navigates through the router. Its `href` is real, so it opens in a new tab and works
 * before the app loads. Modified clicks and `target`, `download` and `rel="external"` are the browser's.
 */
export function Link<T extends string | AnyRoute = string>(props: LinkProps<T>): ReactElement {
  const router = useRouter();
  const { to, params, query, hash, replace, state, activeClass, exact, prefetch, onClick, onPointerEnter, onFocus, className, ...rest } = props as LinkCommon & {
    to: string | AnyRoute;
    params?: Record<string, unknown>;
    query?: Record<string, unknown>;
    hash?: string;
  };
  const target = { params, query, hash };
  const href = useRouterState(() => router.href(to as never, target as never));
  const active = useRouterState(() => (activeClass ? router.isActive(to, { exact, params }) : false));
  const warm = () => {
    if (prefetch) void router.prefetch(to, target);
  };
  const click = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || !isPlainClick(e.nativeEvent) || isNativeAnchor(e.currentTarget)) return;
    e.preventDefault();
    router.navigate(to as never, { replace, state, params, query, hash } as never).catch((err) => console.error('[@surgijs/router]', err));
  };
  return createElement('a', {
    ...rest,
    href,
    className: [className, active ? activeClass : ''].filter(Boolean).join(' ') || undefined,
    'aria-current': active && exact ? 'page' : rest['aria-current'],
    onClick: click,
    onPointerEnter: (e: never) => (onPointerEnter?.(e), warm()),
    onFocus: (e: never) => (onFocus?.(e), warm()),
  });
}

/** `useMemo` for a router created in a component; most apps create one at module level. */
export function useCreateRouter(create: () => Router, deps: readonly unknown[] = []): Router {
  const router = useMemo(create, deps);
  useEffect(() => () => router.destroy(), [router]);
  return router;
}
