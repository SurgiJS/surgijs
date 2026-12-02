import { interceptLinks } from './links';
import { memoryHistory, slashHistory, type HistoryDriver, type HistoryLocation } from './history';
import { buildPath, hashSuffix, joinUrl, parseQuery, resolveUrl, splitUrl, stringifyQuery } from './path';
import {
  Redirect,
  RouteRecord,
  RouteTable,
  type AnyRoute,
  type Guard,
  type GuardResult,
  type Match,
  type RouteArgs,
  type RouteContext,
  type RouteDef,
} from './routes';
import { deepEqual, drive, isThenable } from './util';

/** What the router needs of `@surgijs/store`; any `Store` fits. */
export interface StoreLike {
  get(): Record<string, any>;
  set(key: any, value: any): void;
  subscribe(selector: (state: any) => unknown, listener: (value: any, prev: any) => void, options?: { equals?: (a: any, b: any) => boolean }): () => void;
  status(key: any): { isFetching: boolean };
  hydrate?(snapshot: any): void;
  dehydrate?(options?: any): any;
}

/** The part of the location a store keeps, under `storeKey` (`route` by default). */
export interface RouteSlice {
  path: string;
  params: Record<string, any>;
  query: Record<string, any>;
  hash: string;
}

export interface RouteLocation {
  /** Path, query and hash: `/users/42?tab=posts#bio`. */
  url: string;
  path: string;
  /** With the leading `?`, or empty. */
  search: string;
  /** With the leading `#`, or empty. */
  hash: string;
  /** Path parameters after validation: `p.int()` gives a number. */
  params: Record<string, any>;
  query: Record<string, any>;
  /** The routes from the outermost layout to the matched one, empty when nothing matches. */
  matches: Match[];
  route: RouteRecord | null;
}

export interface RouteError {
  error: unknown;
  /** The depth of the route that failed. */
  level: number;
  /** The depth of the outlet that shows the failure: the nearest route with an `errorComponent`, else `level`. */
  at: number;
}

export interface RouterState extends RouteLocation {
  /** 200, the `status` of the route, 404 when nothing matches or 500 when `lazy` or `load` failed. */
  status: number;
  /** What `load` returned, by depth. */
  data: unknown[];
  /** The `state` the entry was navigated with. */
  state: unknown;
  error: RouteError | null;
  /** Set when the location is the result of a redirect: where the request started and the status to answer with. */
  redirect: { from: string; status: number } | null;
  /** A navigation is waiting for `lazy`, `load`, `preload` or an asynchronous guard. */
  isPending: boolean;
  /** The URL being navigated to while `isPending`. */
  pending: string | null;
}

export interface NavigationResult {
  /** `done`: committed; `blocked`: a guard said no; `cancelled`: another navigation took over. */
  type: 'done' | 'blocked' | 'cancelled';
  state: RouterState;
}

export interface NavigateOptions {
  /** Rewrite the current history entry instead of adding one. */
  replace?: boolean;
  /** Kept with the history entry; read it from `state.state`. */
  state?: unknown;
}

export interface UrlOptions {
  query?: Record<string, unknown>;
  hash?: string;
}

export interface LeaveContext {
  to: string;
  from: RouterState;
}

export type LeaveGuard = (ctx: LeaveContext) => boolean | void | PromiseLike<boolean | void>;

export interface NavFn<T> {
  <R extends AnyRoute>(to: R, options: NavigateOptions & RouteArgs<R>): T;
  (to: string, options?: NavigateOptions & UrlOptions): T;
}

export interface SubscribeOptions<T> {
  equals?: (a: T, b: T) => boolean;
  fireImmediately?: boolean;
}

export interface RouterSnapshot {
  /** The URL (path and query) the data belongs to. */
  url: string;
  /** What `load` returned, by depth. */
  data: unknown[];
  store?: unknown;
}

export interface RouterOptions {
  routes: readonly RouteDef[];
  /** Where the location lives. Default: `slashHistory({ base })` in a browser, `memoryHistory(url)` elsewhere or when `url` is set. */
  history?: HistoryDriver;
  /** The path the app is served under, for the default `slashHistory`. */
  base?: string;
  /** The URL to start from without a browser: the request URL on a server. */
  url?: string;
  /** A `@surgijs/store`: the router keeps `{ path, params, query, hash }` in the `storeKey` field and loads `preload` remotes. */
  store?: StoreLike;
  storeKey?: string;
  /** An invalid query does not match the route. Default: it falls back to the field defaults. */
  strictQuery?: boolean;
  caseSensitive?: boolean;
  /** After a navigation, rewrite the URL with `replace` to its canonical form: defaults and invalid query values removed. */
  canonical?: boolean;
  /** Navigate on clicks of `<a>` elements, through shadow roots too. Default: on for browser histories. */
  intercept?: boolean;
  /** Called after each navigation but the first. `autoScroll` is a ready-made one. */
  scroll?: (to: RouterState, from: RouterState | null, info: { pop: boolean }) => void;
  /** What the server sent (`readSnapshot()`): store data and `load` results the first navigation reuses. */
  snapshot?: RouterSnapshot;
}

export interface Router {
  readonly history: HistoryDriver;
  readonly store: StoreLike | undefined;
  readonly routes: readonly RouteRecord[];
  get(): RouterState;
  get<T>(selector: (state: RouterState) => T): T;
  /** Calls `listener` when the selected value changes by deep equality. */
  subscribe<T>(selector: (state: RouterState) => T, listener: (value: T, prev: T) => void, options?: SubscribeOptions<T>): () => void;
  navigate: NavFn<Promise<NavigationResult>>;
  push: NavFn<Promise<NavigationResult>>;
  replace: NavFn<Promise<NavigationResult>>;
  back(): void;
  forward(): void;
  go(delta: number): void;
  /** Merges `patch` into the query (`undefined` removes a key) and navigates; other query keys stay. */
  setQuery(patch: Record<string, unknown> | ((query: Record<string, any>) => Record<string, unknown>), options?: NavigateOptions): Promise<NavigationResult>;
  /** The `href` for an anchor. */
  href: NavFn<string>;
  /** The router URL a target stands for. */
  resolve: NavFn<string>;
  /** Whether the current path is `to` (`exact`) or below it. */
  isActive(to: string | AnyRoute, options?: { exact?: boolean; params?: Record<string, unknown> }): boolean;
  /** Loads the `lazy` components of the routes `to` leads to. */
  prefetch(to: string | AnyRoute, options?: UrlOptions & { params?: Record<string, unknown> }): Promise<void>;
  /** Runs before every navigation, ahead of the route's own guards. */
  beforeEach(guard: Guard): () => void;
  afterEach(hook: (to: RouterState, from: RouterState | null) => void): () => void;
  /** Runs when leaving the current location; `false` stays. */
  beforeLeave(guard: LeaveGuard): () => void;
  /** Settles when the first navigation has. */
  ready(): Promise<void>;
  /** What a server sends to the browser so the first navigation needs neither `load` nor `preload` again. */
  snapshot(options?: { sync?: boolean | string[] }): RouterSnapshot;
  destroy(): void;
}

interface Request {
  url: string;
  replace: boolean;
  state: unknown;
  pop?: boolean;
  delta?: number;
  initial?: boolean;
}

interface Sub {
  selector: (state: RouterState) => unknown;
  listener: (value: any, prev: any) => void;
  equals: (a: any, b: any) => boolean;
  value: unknown;
}

const SCHEME = /^[a-z][a-z\d+.-]*:/i;

const toRedirect = (v: unknown): Redirect | null => (v instanceof Redirect ? v : typeof v === 'string' ? new Redirect(v, 302) : null);

/** Waits until a remote has settled, retaining it meanwhile. `release` ends the retention. */
function waitRemote(store: StoreLike, key: string, signal: AbortSignal): { release: () => void; done: Promise<void> | undefined } {
  let stop: (() => void) | undefined;
  let finished = false;
  let resolve!: () => void;
  const done = new Promise<void>((r) => (resolve = r));
  const finish = (): void => {
    if (finished) return;
    finished = true;
    resolve();
  };
  stop = store.subscribe(
    () => store.status(key),
    (st) => {
      if (!st.isFetching) finish();
    },
    { equals: () => false },
  );
  const release = (): void => {
    stop?.();
    stop = undefined;
    finish();
  };
  if (!store.status(key).isFetching) return { release, done: undefined };
  signal.addEventListener('abort', finish, { once: true });
  return { release, done };
}

const slice = (s: RouteLocation): RouteSlice => ({ path: s.path, params: s.params, query: s.query, hash: s.hash });

const share = <T>(prev: T, next: T): T => (deepEqual(prev, next) ? prev : next);

function blank(): RouterState {
  return {
    url: '',
    path: '',
    search: '',
    hash: '',
    params: {},
    query: {},
    matches: [],
    route: null,
    status: 0,
    data: [],
    state: undefined,
    error: null,
    redirect: null,
    isPending: false,
    pending: null,
  };
}

export function createRouter(options: RouterOptions): Router {
  const table = new RouteTable(options.routes, options);
  const driver =
    options.history ?? (options.url !== undefined || typeof window === 'undefined' ? memoryHistory(options.url ?? '/') : slashHistory({ base: options.base }));
  const store = options.store;
  const storeKey = options.storeKey ?? 'route';
  if (store && !(storeKey in store.get())) {
    throw new Error(`@surgijs/router: the store has no "${storeKey}" field; add \`${storeKey}: { path: '/', params: {}, query: {}, hash: '' }\` to createStore`);
  }

  let state = blank();
  let dataKeys: string[] = [];
  let navId = 0;
  let ctrl: AbortController | null = null;
  let ignorePops = 0;
  /** How far the browser has moved by back and forward since the last commit. */
  let popOffset = 0;
  let retained: (() => void)[] = [];
  let snapshot = options.snapshot;
  const subs = new Set<Sub>();
  const each: Guard[] = [];
  const after = new Set<(to: RouterState, from: RouterState | null) => void>();
  const leaving = new Set<LeaveGuard>();

  const notify = (): void => {
    for (const sub of [...subs]) {
      try {
        const value = sub.selector(state);
        if (sub.equals(sub.value, value)) continue;
        const prev = sub.value;
        sub.value = value;
        sub.listener(value, prev);
      } catch (e) {
        console.error('[@surgijs/router]', e);
      }
    }
  };

  /** `afterEach` hooks, then `scroll` unless `info` is null. A throwing hook does not undo the commit or stop the others. */
  const runAfter = (to: RouterState, from: RouterState | null, info: { pop: boolean } | null): void => {
    for (const hook of [...after]) {
      try {
        hook(to, from);
      } catch (e) {
        console.error('[@surgijs/router]', e);
      }
    }
    if (!info) return;
    try {
      options.scroll?.(to, from, info);
    } catch (e) {
      console.error('[@surgijs/router]', e);
    }
  };

  const loadLazy = (rec: RouteRecord): Promise<void> => {
    if (!rec.lazy) return Promise.resolve();
    return (rec.loading ||= rec.lazy().then(
      (mod) => {
        rec.component = mod && typeof mod === 'object' && 'default' in mod ? (mod as { default: unknown }).default : mod;
        rec.lazy = undefined;
      },
      (error) => {
        rec.loading = undefined;
        throw error;
      },
    ));
  };

  const keyOf = (rec: RouteRecord, params: Record<string, any>, search: string): string => {
    const own: Record<string, unknown> = {};
    for (const s of rec.segs) if (s.kind !== 0) own[s.name] = params[s.name];
    return JSON.stringify([rec.id, own, search]);
  };

  const redirectUrl = (r: Redirect, from: RouteLocation): string => {
    const { params, query, hash } = r.options;
    return resolve(r.to as never, { params, query, hash } as never, from);
  };

  function resolve(to: string | AnyRoute, opts: { params?: Record<string, unknown>; query?: Record<string, unknown>; hash?: string } = {}, base?: RouteLocation): string {
    const cur = base ?? state;
    const from = splitUrl(cur.url || driver.read().url);
    const tail = (path: string, search: string, hash: string, chain: RouteRecord[]): string =>
      path + (opts.query ? stringifyQuery(table.formatQuery(chain, opts.query)) : search) + (opts.hash !== undefined ? hashSuffix(opts.hash) : hash);
    if (typeof to === 'string') {
      if (SCHEME.test(to)) throw new Error(`@surgijs/router: "${to}" is outside the router; use a plain <a href> or location.assign`);
      const url = splitUrl(resolveUrl(to, from));
      if (!opts.query) return tail(url.path, url.search, opts.hash !== undefined ? '' : url.hash, []);
      return tail(url.path, '', url.hash, table.find(url.path, '')?.chain ?? []);
    }
    const rec = table.byDef.get(to);
    if (!rec) throw new Error(`@surgijs/router: route "${to.path}" is not part of this router's routes`);
    const chain = rec.chain;
    const params = table.formatParams(chain, { ...cur.params, ...opts.params });
    return tail(buildPath(rec.segs, params), '', '', chain);
  }

  const setPending = (url: string): void => {
    state = { ...state, isPending: true, pending: url };
    notify();
  };

  const releaseAll = (list: (() => void)[]): void => {
    for (const release of list) release();
  };

  function* pipeline(req: Request, id: number, signal: AbortSignal): Generator<unknown, NavigationResult, any> {
    const from = state.url ? state : null;
    const stale = (): boolean => id !== navId;
    const cancelled = (): NavigationResult => ({ type: 'cancelled', state });
    const blocked = (): NavigationResult => ({ type: 'blocked', state });
    const aborted = new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
    // A superseded navigation stops waiting at once, even when a guard or `load` ignores its signal.
    const wait = <T>(v: T): T | Promise<T> => (isThenable(v) ? (Promise.race([v, aborted]) as Promise<T>) : v);

    const first = splitUrl(req.url);
    if (from && !req.initial && first.path === from.path && first.search === from.search) {
      const url = joinUrl(first);
      if (!req.pop) driver[req.replace || url === from.url ? 'replace' : 'push'](url, req.state);
      state = { ...from, url, hash: first.hash, state: req.state, redirect: null, isPending: false, pending: null };
      popOffset = 0;
      if (store) store.set(storeKey, slice(state));
      notify();
      runAfter(state, from, req.pop ? null : { pop: false });
      return { type: 'done', state };
    }

    if (from) {
      for (const guard of [...leaving]) {
        const ok: boolean | void = yield wait(guard({ to: req.url, from }));
        if (stale()) return cancelled();
        if (ok === false) return blocked();
      }
    }

    let url = req.url;
    let replace = req.replace;
    let redirected = null as RouterState['redirect'];

    for (let hop = 0; ; hop++) {
      if (hop > 8) throw new Error(`@surgijs/router: too many redirects starting at "${req.url}"`);
      const parts = splitUrl(url);
      const found = table.find(parts.path, parts.search);
      const chain = found?.chain ?? [];
      const leaf = chain[chain.length - 1];
      const loc: RouteLocation = {
        url: joinUrl(parts),
        path: parts.path,
        search: parts.search,
        hash: parts.hash,
        params: found?.params ?? {},
        query: found?.query ?? parseQuery(parts.search),
        matches: chain.map((route) => ({ route, params: found!.params })),
        route: leaf ?? null,
      };
      if (options.canonical && found) {
        const raw = parseQuery(parts.search);
        for (const k in found.query) delete raw[k];
        for (const rec of chain) rec.query?.keys?.forEach((k) => delete raw[k]);
        const search = stringifyQuery({ ...raw, ...table.formatQuery(chain, found.query) });
        if (search !== parts.search) {
          url = parts.path + search + parts.hash;
          continue;
        }
      }
      const ctx: RouteContext = { to: loc, from, params: loc.params, query: loc.query, signal, store, router };
      const box: { target: Redirect | null; failure: { error: unknown; level: number } | null } = { target: null, failure: null };
      const fail = (error: unknown, level: number): void => {
        if (error instanceof Redirect) box.target ??= error;
        else if (!box.failure || level < box.failure.level) box.failure = { error, level };
      };

      if (leaf?.def.redirect) {
        const r = leaf.def.redirect;
        box.target = toRedirect(typeof r === 'function' ? r(ctx) : r);
      }
      if (!box.target) {
        const steps: [Guard, number][] = [
          ...each.map((g): [Guard, number] => [g, Math.max(0, chain.length - 1)]),
          ...chain.flatMap((rec, level) => ([] as Guard[]).concat(rec.def.beforeEnter ?? []).map((g): [Guard, number] => [g, level])),
        ];
        for (const [guard, level] of steps) {
          let res: GuardResult;
          try {
            res = yield wait(guard(ctx));
          } catch (error) {
            if (stale()) return cancelled();
            fail(error, level);
            break;
          }
          if (stale()) return cancelled();
          if (res === false) return blocked();
          if ((box.target = toRedirect(res))) break;
        }
      }
      if (box.target) {
        const r = box.target;
        url = redirectUrl(r, loc);
        redirected = { from: redirected?.from ?? req.url, status: r.status };
        replace = r.options.replace ?? replace;
        continue;
      }

      const data: unknown[] = new Array(chain.length);
      const keys = chain.map((rec) => keyOf(rec, loc.params, parts.search));
      const work: PromiseLike<unknown>[] = [];
      const next: (() => void)[] = [];
      // A guard that threw denies the route as much as one that said no: nothing of it loads.
      const denied = box.failure !== null;
      const hydrated = req.initial && snapshot && splitUrl(snapshot.url).path === parts.path && splitUrl(snapshot.url).search === parts.search ? snapshot.data : null;

      if (!denied) chain.forEach((rec, level) => {
        if (rec.lazy) work.push(loadLazy(rec).catch((e) => fail(e, level)));
      });

      if (store && !denied) {
        const preload = new Map<string, number>();
        chain.forEach((rec, level) => rec.def.preload?.forEach((key) => preload.has(key) || preload.set(key, level)));
        if (preload.size) {
          store.set(storeKey, slice(loc));
          for (const [key, level] of preload) {
            try {
              const w = waitRemote(store, key, signal);
              next.push(w.release);
              if (w.done) work.push(w.done);
            } catch (e) {
              fail(e, level);
            }
          }
        }
      }

      if (!denied) chain.forEach((rec, level) => {
        const load = rec.def.load;
        if (!load) return;
        if (hydrated) {
          data[level] = hydrated[level];
          return;
        }
        if (from && dataKeys[level] === keys[level] && from.matches[level]?.route === rec && from.error?.level !== level) {
          data[level] = from.data[level];
          return;
        }
        try {
          const result = load(ctx);
          if (isThenable(result)) {
            work.push(
              Promise.resolve(result).then(
                (v) => void (data[level] = v),
                (e) => fail(e, level),
              ),
            );
          } else data[level] = result;
        } catch (e) {
          fail(e, level);
        }
      });

      if (work.length) yield wait(Promise.all(work));
      if (stale()) {
        releaseAll(next);
        return cancelled();
      }
      const late = box.target as Redirect | null;
      if (late) {
        releaseAll(next);
        const r = late;
        url = redirectUrl(r, loc);
        redirected = { from: redirected?.from ?? req.url, status: r.status };
        replace = r.options.replace ?? replace;
        continue;
      }

      const failed = box.failure;
      let at = failed ? failed.level : 0;
      if (failed) for (let i = failed.level; i >= 0; i--) if (chain[i]!.errorComponent) {
        at = i;
        break;
      }
      const params = share(state.params, loc.params);
      const committed: RouterState = {
        ...loc,
        params,
        query: share(state.query, loc.query),
        matches: chain.map((route, i) => {
          const prev = state.matches[i];
          return prev && prev.route === route && prev.params === params ? prev : { route, params };
        }),
        status: failed ? 500 : (leaf?.def.status ?? (found ? 200 : 404)),
        data: share(state.data, data),
        state: req.state,
        error: failed ? { error: failed.error, level: failed.level, at } : null,
        redirect: redirected,
        isPending: false,
        pending: null,
      };

      const finalUrl = committed.url;
      if (req.initial) {
        if (finalUrl !== driver.read().url) driver.replace(finalUrl, req.state);
      } else if (req.pop) {
        if (finalUrl !== req.url) driver.replace(finalUrl, req.state);
      } else driver[replace || finalUrl === from?.url ? 'replace' : 'push'](finalUrl, req.state);

      const old = retained;
      retained = next;
      state = committed;
      dataKeys = keys;
      popOffset = 0;
      if (store) store.set(storeKey, slice(committed));
      releaseAll(old);
      notify();
      runAfter(committed, from, req.initial ? null : { pop: !!req.pop });
      return { type: 'done', state: committed };
    }
  }

  const start = (req: Request): Promise<NavigationResult> => {
    const id = ++navId;
    ctrl?.abort();
    ctrl = new AbortController();
    const settle = (): void => {
      if (id === navId && state.isPending) {
        state = { ...state, isPending: false, pending: null };
        notify();
      }
    };
    let out: NavigationResult | Promise<NavigationResult>;
    try {
      out = drive(pipeline({ ...req, url: joinUrl(splitUrl(req.url)) }, id, ctrl.signal), () => id === navId && setPending(req.url));
    } catch (e) {
      settle();
      return Promise.reject(e);
    }
    return Promise.resolve(out).then(
      (result) => {
        if (result.type !== 'done') {
          settle();
          if (store && state.url && id === navId) store.set(storeKey, slice(state));
          if (result.type === 'blocked' && req.pop && id === navId) {
            if (popOffset) {
              ignorePops++;
              driver.go(-popOffset);
            } else driver.replace(state.url, state.state);
          }
        }
        return result;
      },
      (e) => {
        settle();
        if (store && state.url && id === navId) store.set(storeKey, slice(state));
        throw e;
      },
    );
  };

  const navigate = (replace: boolean | undefined) =>
    ((to: string | AnyRoute, opts: NavigateOptions & UrlOptions & { params?: Record<string, unknown> } = {}) =>
      start({ url: resolve(to, opts), replace: replace ?? !!opts.replace, state: opts.state })) as unknown as NavFn<Promise<NavigationResult>>;

  const unlisten = driver.listen((loc: HistoryLocation, delta: number) => {
    popOffset += delta;
    if (ignorePops > 0) {
      ignorePops--;
      return;
    }
    start({ url: loc.url, replace: true, state: loc.state, pop: true, delta }).catch((e) => console.error('[@surgijs/router]', e));
  });

  const router: Router = {
    history: driver,
    store,
    routes: table.records,
    get: ((selector?: (s: RouterState) => unknown) => (selector ? selector(state) : state)) as Router['get'],
    subscribe(selector, listener, opts) {
      const sub: Sub = { selector, listener, equals: (opts?.equals as Sub['equals']) ?? deepEqual, value: selector(state) };
      subs.add(sub);
      if (opts?.fireImmediately) listener(sub.value as never, sub.value as never);
      return () => void subs.delete(sub);
    },
    navigate: navigate(undefined),
    push: navigate(false),
    replace: navigate(true),
    back: () => driver.go(-1),
    forward: () => driver.go(1),
    go: (delta) => driver.go(delta),
    setQuery(patch, opts) {
      const cur = state.query;
      const next = typeof patch === 'function' ? patch(cur) : { ...cur, ...patch };
      const rest = parseQuery(state.search);
      for (const k in cur) delete rest[k];
      for (const k in next) delete rest[k];
      const chain = state.matches.map((m) => m.route);
      const search = stringifyQuery({ ...rest, ...table.formatQuery(chain, next) });
      return start({ url: state.path + search + state.hash, replace: !!opts?.replace, state: opts?.state });
    },
    href: ((to: string | AnyRoute, opts?: UrlOptions) => driver.href(resolve(to, opts))) as NavFn<string>,
    resolve: ((to: string | AnyRoute, opts?: UrlOptions) => resolve(to, opts)) as NavFn<string>,
    isActive(to, opts = {}) {
      const fold = (path: string): string[] => (options.caseSensitive ? path : path.toLowerCase()).split('/').filter(Boolean);
      const target = fold(splitUrl(resolve(to, { params: opts.params })).path);
      const cur = fold(state.path);
      if (opts.exact) return target.length === cur.length && target.every((s, i) => s === cur[i]);
      return target.length <= cur.length && target.every((s, i) => s === cur[i]);
    },
    async prefetch(to, opts) {
      const url = splitUrl(resolve(to, opts));
      const found = table.find(url.path, url.search);
      await Promise.all((found?.chain ?? []).map((rec) => loadLazy(rec).catch(() => {})));
    },
    beforeEach(guard) {
      each.push(guard);
      return () => void each.splice(each.indexOf(guard) >>> 0, 1);
    },
    afterEach(hook) {
      after.add(hook);
      return () => void after.delete(hook);
    },
    beforeLeave(guard) {
      leaving.add(guard);
      return () => void leaving.delete(guard);
    },
    ready: () => initial,
    snapshot(opts) {
      return { url: state.path + state.search, data: state.data, store: store?.dehydrate?.(opts) };
    },
    destroy() {
      ctrl?.abort();
      navId++;
      unlisten();
      stopIntercept();
      releaseAll(retained);
      retained = [];
      subs.clear();
    },
  };

  if (snapshot?.store && store?.hydrate) store.hydrate(snapshot.store);
  const at = driver.read();
  const initial: Promise<void> = start({ url: at.url, replace: true, state: at.state, initial: true }).then(
    () => {
      snapshot = undefined;
    },
    (e) => {
      snapshot = undefined;
      console.error('[@surgijs/router]', e);
      throw e;
    },
  );
  initial.catch(() => {});
  const stopIntercept = (options.intercept ?? driver.kind === 'browser') && typeof document !== 'undefined' ? interceptLinks(router) : () => {};
  return router;
}
