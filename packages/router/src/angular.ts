import { DestroyRef, InjectionToken, inject, signal, type Provider, type Signal } from '@angular/core';
import type { LeaveGuard, Router, RouterState } from './router';
import type { AnyRoute, RouteParams, RouteQuery } from './routes';
import { deepEqual } from './util';

export const ROUTER = new InjectionToken<Router>('@surgijs/router');

/** `providers: [provideRouter(router)]` makes the router injectable. */
export function provideRouter(router: Router): Provider {
  return { provide: ROUTER, useValue: router };
}

export function injectRouter(): Router {
  return inject(ROUTER);
}

export interface RouterSignalOptions<T> {
  /** Defaults to structural `deepEqual`. */
  equals?: (a: T, b: T) => boolean;
  /** Ends the subscription when it is destroyed. Defaults to `inject(DestroyRef)`, so the call runs in an injection context. */
  destroyRef?: DestroyRef;
}

/** A router selector as a read-only Angular signal, updated until the injection context is destroyed. */
export function fromRouter<T>(router: Router, selector: (state: RouterState) => T, options: RouterSignalOptions<T> = {}): Signal<T> {
  const destroyRef = options.destroyRef ?? inject(DestroyRef);
  const value = signal<T>(router.get(selector));
  const stop = router.subscribe(selector, (next) => value.set(next), { equals: options.equals ?? deepEqual });
  try {
    destroyRef.onDestroy(stop);
  } catch (error) {
    stop();
    throw error;
  }
  return value.asReadonly();
}

export const injectLocation = () => fromRouter(injectRouter(), (s) => ({ url: s.url, path: s.path, search: s.search, hash: s.hash }));
export const injectParams = <R extends AnyRoute = AnyRoute>(_route?: R) => fromRouter(injectRouter(), (s) => s.params as RouteParams<R>);
export const injectQuery = <R extends AnyRoute = AnyRoute>(_route?: R) => fromRouter(injectRouter(), (s) => s.query as RouteQuery<R>);
export const injectIsPending = () => fromRouter(injectRouter(), (s) => s.isPending);

/** What `load` returned for the route at `level` (the leaf when omitted). */
export const injectLoaderData = <T = unknown>(level?: number) =>
  fromRouter(injectRouter(), (s) => s.data[level ?? s.data.length - 1] as T | undefined);

export interface OutletView {
  /** The component to render, for `NgComponentOutlet`. */
  component: unknown;
  /** Inputs for it: `{ error }` for an error component. */
  inputs: Record<string, unknown>;
  /** The depth for the outlet inside it. */
  next: number;
  /** The failure this outlet shows; `component` is `null` when the route has no error component. */
  error?: unknown;
}

/**
 * What the outlet at `level` renders: the component of the route at that depth, or its error component.
 * Use it with `NgComponentOutlet`. On a failure without an error component `component` is `null` and `error` is set.
 */
export function injectOutlet(level = 0): Signal<OutletView | null> {
  return fromRouter(
    injectRouter(),
    (s): OutletView | null => {
      const rec = s.matches[level]?.route;
      if (!rec) return null;
      const err = s.error && s.error.at === level ? s.error : null;
      return {
        component: (err ? rec.errorComponent : rec.component) ?? null,
        inputs: err ? { error: err.error } : {},
        next: level + 1,
        ...(err && { error: err.error }),
      };
    },
    { equals: (a, b) => (a === null || b === null ? a === b : a.component === b.component && a.next === b.next && a.inputs.error === b.inputs.error) },
  );
}

/** Registers a leave guard until the injection context is destroyed. */
export function injectBeforeLeave(guard: LeaveGuard, destroyRef: DestroyRef = inject(DestroyRef)): void {
  const stop = injectRouter().beforeLeave(guard);
  destroyRef.onDestroy(stop);
}
