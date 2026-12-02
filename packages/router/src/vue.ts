import {
  defineComponent,
  getCurrentScope,
  h,
  inject,
  onScopeDispose,
  provide,
  shallowRef,
  type App,
  type EffectScope,
  type InjectionKey,
  type PropType,
  type ShallowRef,
  type VNode,
} from 'vue';
import { isNativeAnchor, isPlainClick } from './links';
import type { LeaveGuard, Router, RouterState } from './router';
import type { AnyRoute, Match, RouteParams, RouteQuery } from './routes';
import { deepEqual } from './util';

const ROUTER: InjectionKey<Router> = Symbol('surgijs-router');
const LEVEL: InjectionKey<number> = Symbol('surgijs-router-level');

export interface RouterRefOptions<T> {
  /** Defaults to structural `deepEqual`. */
  equals?: (a: T, b: T) => boolean;
  /** Ends the subscription when it stops. Defaults to the active effect scope (a component's setup). */
  scope?: EffectScope;
}

/**
 * A router selector as a Vue ref. The subscription ends with the effect scope, so the call runs in a
 * component's setup or `effectScope().run()`, unless `scope` is passed.
 */
export function fromRouter<T>(router: Router, selector: (state: RouterState) => T, options: RouterRefOptions<T> = {}): Readonly<ShallowRef<T>> {
  const scope = options.scope ?? getCurrentScope();
  if (!scope) throw new Error('@surgijs/router: fromRouter needs an active effect scope (component setup or effectScope().run) or a `scope` option');
  const value = shallowRef<T>(router.get(selector));
  if (!scope.active) return value;
  const stop = router.subscribe(selector, (next) => void (value.value = next), { equals: options.equals ?? deepEqual });
  scope.run(() => onScopeDispose(stop));
  return value;
}

/** Provides the router to `RouterView`, `RouterLink` and the composables, and registers both components. */
export function createRouterPlugin(router: Router): { install(app: App): void } {
  return {
    install(app) {
      app.provide(ROUTER, router);
      app.component('RouterView', RouterView);
      app.component('RouterLink', RouterLink);
    },
  };
}

export function useRouter(): Router {
  const router = inject(ROUTER, null);
  if (!router) throw new Error('@surgijs/router: no router; install createRouterPlugin(router) or provide it');
  return router;
}

/** For `app.provide(routerKey, router)` when the plugin is not used. */
export const routerKey = ROUTER;

const LevelScope = defineComponent({
  props: { level: { type: Number, required: true } },
  setup(props, { slots }) {
    provide(LEVEL, props.level);
    return () => slots.default?.();
  },
});

/**
 * Renders the route at this depth below the layouts of its parents. A failed `load` or `lazy` renders the
 * `errorComponent` of the nearest route that has one, with an `error` prop; without any, the error is thrown
 * to the nearest `onErrorCaptured`. The default slot is shown when no route matches at this depth.
 */
export const RouterView = defineComponent({
  name: 'RouterView',
  setup(_, { slots }) {
    const router = useRouter();
    const level = inject(LEVEL, 0);
    const route = fromRouter(router, (s) => s.matches[level]?.route ?? null, { equals: Object.is });
    const failure = fromRouter(router, (s) => (s.error && s.error.at === level ? s.error : null), { equals: Object.is });
    return (): VNode | VNode[] | undefined => {
      const rec = route.value;
      if (!rec) return slots.default?.();
      const err = failure.value;
      if (err && !rec.errorComponent) throw err.error;
      const component = err ? rec.errorComponent : rec.component;
      return h(LevelScope, { level: level + 1 }, { default: () => (component ? h(component as never, err ? { error: err.error } : null) : h(RouterView)) });
    };
  },
});

/** An `<a>` that navigates through the router and keeps a real `href`. */
export const RouterLink = defineComponent({
  name: 'RouterLink',
  props: {
    to: { type: [String, Object] as PropType<string | AnyRoute>, required: true },
    params: Object as PropType<Record<string, unknown>>,
    query: Object as PropType<Record<string, unknown>>,
    hash: String,
    replace: Boolean,
    state: null as unknown as PropType<unknown>,
    activeClass: String,
    exact: Boolean,
  },
  setup(props, { slots, attrs }) {
    const router = useRouter();
    const target = () => ({ params: props.params, query: props.query, hash: props.hash });
    const href = fromRouter(router, () => router.href(props.to as never, target() as never), { equals: Object.is });
    const active = fromRouter(router, () => (props.activeClass ? router.isActive(props.to, { exact: props.exact, params: props.params }) : false), { equals: Object.is });
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || !isPlainClick(e) || isNativeAnchor(e.currentTarget as Element)) return;
      e.preventDefault();
      router
        .navigate(props.to as never, { replace: props.replace, state: props.state, ...target() } as never)
        .catch((err) => console.error('[@surgijs/router]', err));
    };
    return () =>
      h('a', { ...attrs, href: href.value, class: [attrs.class, active.value ? props.activeClass : null], onClick: click }, slots.default?.());
  },
});

export function useLocation(): Readonly<ShallowRef<{ url: string; path: string; search: string; hash: string }>> {
  return fromRouter(useRouter(), (s) => ({ url: s.url, path: s.path, search: s.search, hash: s.hash }));
}

export function useParams<R extends AnyRoute = AnyRoute>(_route?: R): Readonly<ShallowRef<RouteParams<R>>> {
  return fromRouter(useRouter(), (s) => s.params as RouteParams<R>);
}

export function useQuery<R extends AnyRoute = AnyRoute>(_route?: R): Readonly<ShallowRef<RouteQuery<R>>> {
  return fromRouter(useRouter(), (s) => s.query as RouteQuery<R>);
}

/** The match at the depth of the component that calls it (the leaf outside routed components). */
export function useMatch(): Readonly<ShallowRef<Match | undefined>> {
  const level = inject(LEVEL, 0) - 1;
  return fromRouter(
    useRouter(),
    (s) => s.matches[level < 0 ? s.matches.length - 1 : level],
    { equals: (a, b) => a?.route === b?.route && a?.params === b?.params },
  );
}

/** What `load` returned for the route of the component that calls it. */
export function useLoaderData<T = unknown>(): Readonly<ShallowRef<T | undefined>> {
  const level = inject(LEVEL, 0) - 1;
  return fromRouter(useRouter(), (s) => s.data[level < 0 ? s.data.length - 1 : level] as T | undefined);
}

export function useIsPending(): Readonly<ShallowRef<boolean>> {
  return fromRouter(useRouter(), (s) => s.isPending);
}

export function useIsActive(to: string | AnyRoute, options?: { exact?: boolean; params?: Record<string, unknown> }): Readonly<ShallowRef<boolean>> {
  const router = useRouter();
  return fromRouter(router, () => router.isActive(to, options));
}

/** Registers a leave guard for the lifetime of the component's scope. */
export function useBeforeLeave(guard: LeaveGuard): void {
  const stop = useRouter().beforeLeave(guard);
  if (getCurrentScope()) onScopeDispose(stop);
}
