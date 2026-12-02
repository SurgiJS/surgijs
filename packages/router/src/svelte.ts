import { isNativeAnchor, isPlainClick } from './links';
import type { NavigateOptions, Router, RouterState } from './router';
import type { AnyRoute, RouteParams, RouteQuery } from './routes';
import { deepEqual } from './util';

/**
 * The Svelte store contract: `subscribe(run)` calls `run` with the current value and returns an
 * unsubscribe function. Compatible with `svelte/store`'s `Readable`, so `$value` and `derived()` work.
 */
export interface RouterReadable<T> {
  subscribe(run: (value: T) => void, invalidate?: () => void): () => void;
}

/** A router selector as a Svelte store. Each subscriber opens its own router subscription. */
export function fromRouter<T>(router: Router, selector: (state: RouterState) => T, equals: (a: T, b: T) => boolean = deepEqual): RouterReadable<T> {
  return {
    subscribe(run) {
      const stop = router.subscribe(selector, (value) => run(value), { equals });
      try {
        run(router.get(selector));
      } catch (error) {
        stop();
        throw error;
      }
      return stop;
    },
  };
}

export const fromLocation = (router: Router) => fromRouter(router, (s) => ({ url: s.url, path: s.path, search: s.search, hash: s.hash }));
export const fromParams = <R extends AnyRoute = AnyRoute>(router: Router, _route?: R) => fromRouter(router, (s) => s.params as RouteParams<R>);
export const fromQuery = <R extends AnyRoute = AnyRoute>(router: Router, _route?: R) => fromRouter(router, (s) => s.query as RouteQuery<R>);
export const fromPending = (router: Router) => fromRouter(router, (s) => s.isPending);

/** What `load` returned for the route at `level` (the leaf when omitted). */
export const fromLoaderData = <T = unknown>(router: Router, level?: number) =>
  fromRouter(router, (s) => s.data[level ?? s.data.length - 1] as T | undefined);

export interface OutletView {
  /** The component to render: the route's, or its `errorComponent` after a failure. */
  component: unknown;
  /** Props for it: `{ error }` for an error component. */
  props: Record<string, unknown>;
  /** The depth for the outlet inside it. */
  next: number;
  /** The failure this outlet shows; `component` is `null` when the route has no error component. */
  error?: unknown;
}

/**
 * What the outlet at `level` renders: the component of the route at that depth, or its error component.
 * On a failure without an error component `component` is `null` and `error` is set. `null` when no route matches there.
 */
export function fromOutlet(router: Router, level = 0): RouterReadable<OutletView | null> {
  return fromRouter(
    router,
    (s): OutletView | null => {
      const rec = s.matches[level]?.route;
      if (!rec) return null;
      const err = s.error && s.error.at === level ? s.error : null;
      return {
        component: (err ? rec.errorComponent : rec.component) ?? null,
        props: err ? { error: err.error } : {},
        next: level + 1,
        ...(err && { error: err.error }),
      };
    },
    (a, b) => (a === null || b === null ? a === b : a.component === b.component && a.next === b.next && a.props.error === b.props.error),
  );
}

export interface LinkActionOptions extends NavigateOptions {
  router: Router;
}

/**
 * `use:link={{ router }}` on an `<a href>`: a plain click navigates through the router. Not needed
 * while the router intercepts clicks itself (the default for browser histories).
 */
export function link(node: HTMLAnchorElement, options: LinkActionOptions): { update(next: LinkActionOptions): void; destroy(): void } {
  let current = options;
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || !isPlainClick(e) || isNativeAnchor(node)) return;
    const url = current.router.history.fromHref(new URL(node.href, location.href));
    if (url === null) return;
    e.preventDefault();
    const { router, ...rest } = current;
    router.navigate(url, rest).catch((err) => console.error('[@surgijs/router]', err));
  };
  node.addEventListener('click', onClick);
  return {
    update: (next) => void (current = next),
    destroy: () => node.removeEventListener('click', onClick),
  };
}
