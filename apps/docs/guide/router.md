# Router

`@surgijs/router` is a small router that does not depend on a UI library. One core (`@surgijs/router`) holds the location, matching, guards, data loading and history; thin adapters bind it to SurgiJS, React, Vue, Svelte and Angular. It works with [`@surgijs/store`](/guide/store): routes name the remotes they need, the router loads them before the page shows, and the server hands the loaded data to the browser so nothing loads twice.

```bash
npm i @surgijs/router
```

`@surgijs/core` and `@surgijs/store` are optional peers: install what you use.

## Quick start

```tsx
import { createRouter } from '@surgijs/router';
import { Outlet, RouterProvider } from '@surgijs/router/core';

const routes = [
  {
    path: '/',
    component: Layout,
    children: [
      { path: '', component: Home },
      { path: 'users/:id', component: User, load: ({ params }) => fetchUser(params.id) },
    ],
  },
  { path: '/*rest', component: NotFound, status: 404 },
];

const router = createRouter({ routes });

export const App = () => <RouterProvider router={router} />;
```

`Layout` renders its child with `<Outlet />`. A route component is a plain function that takes no props; it reads the location with hooks (`useParams`, `useQuery`, `useLoaderData`, …).

## Routes

A route is an object:

| Field | Meaning |
| --- | --- |
| `path` | `users`, `:id`, `:id?`, `*rest` or `''` (index). Relative to the parent; a path that starts with `/` is absolute. |
| `component` | What to render: whatever the UI library takes. |
| `lazy` | `() => import('./user')`. The module's `default` export (or the module itself) becomes the component, loaded before the route is entered. |
| `children` | Nested routes, rendered by `<Outlet />` in the parent. |
| `parent` | Attaches the route to a parent object without listing it in `children`. |
| `params`, `query`, `strictQuery` | [Typed parameters](#typed-params-and-query). |
| `beforeEnter` | A [guard](#guards-and-redirects) or an array of them. |
| `redirect` | A path, or a function that returns a path or `redirect(...)`. |
| `load` | Fetches data for the route. |
| `preload` | Keys of [store remotes](#store) to load before the route is entered. |
| `errorComponent` | Rendered in place of the route when `lazy` or `load` fails. |
| `status` | HTTP status of the page (200 by default; 404 when nothing matches, 500 on failure). |
| `meta` | Anything: read it from `state.route.meta`. |

A route with children is not matched by itself; give it an index child (`path: ''`). The optional segment (`:id?`) and the splat (`*rest`) must be last.

When several routes match, the most specific wins: a static segment beats a parameter, a parameter beats an optional one, and that beats a splat, segment by segment from the left. Order in the array does not matter. Matching ignores a trailing slash and the case of the path (`caseSensitive: true` changes the latter). Segments are decoded one at a time, so `%2F` stays inside its segment; in a splat parameter it stays `%2F` (`/files/a%2Fb/c` gives `rest: 'a%2Fb/c'`). The router keeps one spelling per path, the one `location.pathname` shows: `/t/café` and `/t/caf%C3%A9` are the same path, and a run of leading slashes becomes one.

## Navigation

```ts
await router.navigate('/users/42');           // adds a history entry
await router.replace('/login');               // rewrites the current entry
await router.navigate('edit');                // relative: /users/42/edit
await router.navigate('..');                  // /users/42 -> /users
await router.navigate('?tab=posts');          // keeps the path, replaces the query
await router.navigate('#bio');                // keeps path and query, sets the hash
await router.navigate('/x', { state: { from: 'menu' } }); // kept with the entry: router.get().state

router.back(); router.forward(); router.go(-2);
await router.setQuery({ page: 3, q: undefined }); // merges into the query; undefined removes a key
```

Relative targets resolve against the current path read as a directory: from `/users/42`, `edit` is `/users/42/edit` and `..` is `/users`. A trailing slash on the current path does not change the result. A target with a scheme (`https://…`) is not a router URL and throws, and so do `//host` and targets that start with a backslash, which browsers read as another origin: a `redirect(query.next)` cannot send users off the site.

`navigate` returns a promise of `{ type, state }`: `done`, `blocked` (a guard said no) or `cancelled` (another navigation started first). A change that only touches the hash or `state` commits at once, without guards (leave guards included) or loaders.

Other methods:

```ts
router.href('/users/42');                // the href for an <a>, with the base or hash prefix applied
router.resolve('edit');                  // the router URL a relative target stands for
router.isActive('/users');               // current path is /users or below
router.isActive('/users', { exact: true });
await router.prefetch('/users/42');      // loads lazy components of the target
router.get();                            // current state
router.subscribe((s) => s.path, (path) => {}); // deep-equal subscription, like the store
```

### The state

`router.get()` returns the committed location:

```ts
{
  url, path, search, hash,     // '/users/42?tab=posts#bio'
  params, query,               // validated values
  matches, route,              // the chain of routes, outermost first, and the leaf
  data,                        // what each level's load returned
  status,                      // 200, 404, 500 or the route's status
  error,                       // { error, level, at } or null
  redirect,                    // { from, status } when a redirect led here
  isPending, pending,          // a navigation is waiting; its URL
  state,                       // the navigation state
}
```

State changes only on commit. While a navigation waits for a guard, `lazy` or `load`, the previous page stays and `isPending` is `true`. A newer navigation cancels the older one: its `signal` aborts.

## URL modes

The default is real paths through the History API. Pass `history` to change where the location lives:

```ts
import { createRouter, hashHistory, slashHistory, memoryHistory } from '@surgijs/router';

createRouter({ routes });                                       // /users/42?tab=posts
createRouter({ routes, base: '/admin' });                       // /admin/users/42
createRouter({ routes, history: hashHistory() });               // /#/users/42
createRouter({ routes, history: hashHistory({ prefix: '#!' }) });  // /#!/users/42
createRouter({ routes, history: hashHistory({ key: 'app' }) });    // /#other=1&app=%2Fusers%2F42
createRouter({ routes, history: memoryHistory('/start') });     // no DOM: tests, servers
```

- `hashHistory()` keeps the router URL in `location.hash`, so a static host needs no rewrite rules. `prefix` sets what comes before the URL.
- `hashHistory({ key })` owns one `key=value` pair of the hash and leaves the rest alone: several routers and the host page can share a hash.
- A hash the router does not own (an `<a href="#section">` under a `#!` prefix or a `key`) is not a navigation: the router stays where it is.
- `hashHistory({ codec })` takes `{ parse(hash): string | null, format(url, hash): string }` for any other scheme.
- Without a browser, or with `url` set, the router uses `memoryHistory`. On a server, pass the request URL: `createRouter({ routes, url: '/users/42?tab=posts' })`.

Every driver keeps an entry index in `history.state`, so a back or forward move reports how far it went. When a [leave guard](#guards-and-redirects) blocks it, the router moves back to where the user was.

## Typed params and query

Declare a route with `defineRoute` to type its parameters and query. Values are validated when the URL is matched, and navigation is checked against the same types:

```ts
import { defineRoute, p } from '@surgijs/router';

export const user = defineRoute({
  path: '/users/:id/:tab?',
  params: { id: p.int() },
  query: {
    page: p.int({ default: 1, min: 1 }),
    sort: p.enum(['asc', 'desc'], { default: 'asc' }),
    tags: p.array(p.string()),
    q: p.string(),
  },
  component: User,
});

router.navigate(user, { params: { id: 7 }, query: { page: 2 } }); // /users/7?page=2
router.href(user, { params: { id: 7 } });                         // /users/7
router.navigate(user, {});                                        // type error: id is required
```

Without `params`, a `:id` parameter is a `string`; `:id?` is `string | undefined`; `*rest` is a `string`. A route with `parent` takes the parent's parameters and query as well.

Fields:

| Field | Value |
| --- | --- |
| `p.string({ default, minLength, maxLength, pattern })` | string |
| `p.number({ default, min, max })`, `p.int(...)` | number |
| `p.boolean({ default })` | `?open` and `?open=true` are `true`; `false` and `0` are `false` |
| `p.enum(values, { default })` | one of the listed strings |
| `p.array(item, { default, format })` | `?tag=a&tag=b` (`format: 'repeat'`) or `?tag=a,b` (`'comma'`) |
| `p.json<T>({ default })` | JSON in the value |
| `p.custom(decode, encode, { default })` | any type; `decode` throws or returns `undefined` for invalid input |

A field with a `default` is never `undefined`; one without is `T | undefined`.

What invalid input does depends on where it is:

- **Path parameters:** an invalid value means the route does not match (a 404 unless another route does).
- **Query:** an invalid value falls back to the field's default. Set `strictQuery: true` on the router or the route to make it not match instead.

Query keys that are not in the schema stay in the URL but not in `query`. `router.href` and `navigate` leave out values equal to their default. With `canonical: true` the router rewrites a URL to that form after matching (with `replace`): defaults and invalid values disappear, so `/list?page=1` and `/list` are one address.

Instead of `p.*` fields, `params` and `query` also take any [Standard Schema](https://standardschema.dev) (Zod 3.24+, Valibot, ArkType) and a plain function:

```ts
import { z } from 'zod';

defineRoute({ path: '/search', query: z.object({ q: z.string().default(''), page: z.coerce.number().int().min(1).catch(1) }) });
defineRoute({ path: '/f', query: (raw) => ({ n: Number(raw.n ?? 0) }) });
```

The schema receives the raw values (`string` or `string[]`) and must validate synchronously; an asynchronous schema fails with an error. When the input fails, the router uses what the schema returns for an empty input (its defaults and `catch` values), or `{}`.

## Guards and redirects

```ts
router.beforeEach(({ to, from, store }) => {
  if (to.route?.def.meta?.auth && !store?.get().user) return redirect('/login', { replace: true });
});

const routes = [
  { path: '/admin', beforeEnter: async () => (await isAdmin()) || '/forbidden' },
  { path: '/old', redirect: '/new' },
  { path: '/moved', redirect: ({ params }) => redirect(`/new/${params.id}`, 301) },
];
```

A guard receives `{ to, from, params, query, signal, store, router }` and returns:

- nothing or `true`: continue;
- `false`: stay (the navigation is `blocked`);
- a string or `redirect(to, { status, replace, params, query, hash })`: go there instead.

`beforeEach` guards run first, then the `beforeEnter` guards of the matched routes from the outermost down. A guard may be asynchronous. Redirects can chain up to eight hops; `state.redirect` keeps the first URL and the status, which a server turns into a response.

`load` can redirect as well: `throw redirect('/login')`. `preload` cannot: a remote that fails stays in its error state.

Leave guards run before the router looks at the target:

```ts
const stop = router.beforeLeave(({ to, from }) => !dirty || confirm('Discard changes?'));
```

`false` keeps the user where they are, also for back and forward, however many steps the browser moved. The hooks `useBeforeLeave` of each adapter register one for the lifetime of a component.

`router.afterEach((to, from) => …)` runs after each commit, for analytics or the document title. A hook that throws is logged; the navigation stays committed and the other hooks run. The `scroll` option takes `(to, from, { pop })` and runs after each navigation but the first; `autoScroll` scrolls to the hash target or the top and leaves back and forward to the browser:

```ts
import { autoScroll } from '@surgijs/router';
createRouter({ routes, scroll: autoScroll });
```

## Loading data

`load` runs for the whole chain in parallel with `lazy` and `preload`, before the page is committed. What it returns lands in `state.data` by depth, and the component reads it with `useLoaderData()`.

```ts
{
  path: 'users/:id',
  lazy: () => import('./user'),
  load: ({ params, signal }) => fetch(`/api/users/${params.id}`, { signal }).then((r) => r.json()),
}
```

- A level whose own parameters and query did not change keeps its data: moving from `/users/1/posts` to `/users/1/settings` does not load the user again.
- `signal` aborts when another navigation takes over or the router is destroyed. The superseded navigation settles as `cancelled` and releases its remotes at once, even when `load` ignores the signal.
- A guard that throws commits a failure at its level (status 500); no `lazy`, `load` or `preload` of the route runs.
- When `load` or `lazy` fails, the router commits the failure: `status` is 500 and `state.error` is `{ error, level, at }`. The outlet at depth `at` renders the `errorComponent` of the nearest route that has one (with an `error` prop); when no route has one, the outlet throws the error to the nearest error boundary of your UI library.
- A redirect thrown from `load` redirects.

### Store

Give the router a store and routes that name remotes to load:

```ts
import { createStore, remote } from '@surgijs/store';
import { createRouter } from '@surgijs/router';

const store = createStore({
  route: { path: '/', params: {}, query: {}, hash: '' }, // the router writes the location here
  user: remote({
    deps: (get) => (get('route') as { params: { id: string } }).params.id,
    fetch: async (get) => loadUser((get('route') as { params: { id: string } }).params.id),
  }),
});

const router = createRouter({
  store,
  routes: [{ path: '/users/:id', component: User, preload: ['user'] }],
});
```

The router keeps `{ path, params, query, hash }` in the sync field `route` (`storeKey` renames it), so a remote's `deps` can depend on the route like on any other field. `preload` loads the listed remotes before the page is committed and keeps them loaded for as long as the route is shown; the previous route's remotes are released after the commit. Components that read the remote from the store (`fromStore`, `useStore`, …) get the data that is already there. A remote that fails stays in its own error state: reading it is the component's concern, and `preload` does not fail the navigation.

## SSR and hydration

On the server, the router starts from the request URL, resolves the first navigation (`ready()`), and hands what it loaded to the browser as a snapshot. On the client it starts from that snapshot, so neither `load` nor remotes run again.

### Server

```tsx
import { renderToString } from '@surgijs/core/server';
import { createRouter } from '@surgijs/router';
import { routerResponse, stateScript, withRouter } from '@surgijs/router/server';
import { App } from './app';
import { routes } from './routes';
import { createAppStore } from './store';

export async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const store = createAppStore();
  const router = createRouter({ routes, store, url: url.pathname + url.search + url.hash });
  await router.ready();

  const html = renderToString('x-app', withRouter(router, App)) + stateScript(router);
  return routerResponse(router, `<!doctype html><body>${html}</body>`);
}
```

- Build the server entry with `generate: 'ssr'` (a separate Vite build, or `generate: 'auto'` in a framework's server graph), so every component under `routes` compiles for the server. The `?ssr` query compiles one module only: import each route component with it when the build is not an SSR build.
- A router and a store are made per request.
- `withRouter(router, App)` wraps the view in `RouterProvider`, so routed components read the request's router from context.
- `stateScript(router)` is a `<script type="application/json" id="__SURGI_DATA__">` with the data of every level and the store's remotes. Its content escapes `<`, so no value can close the element. `stateScript(router, { sync: ['theme'] })` adds sync fields of the store (`true` for all).
- `routerResponse(router, html)` answers with the route's status (404, 500, …) or, when a guard or `load` redirected, with the redirect status and `Location`.
- Stream with `renderToStream` from `@surgijs/core/server` the same way; wait for `router.ready()` first.

### Browser

```ts
// client.ts
import { createRouter, readSnapshot } from '@surgijs/router';
import { hydrateApp } from '@surgijs/router/core';
import { routes } from './routes';
import { store } from './store';

export const router = createRouter({ routes, store, snapshot: readSnapshot() });
await hydrateApp({ router, app: () => import('./app-element') });
```

`hydrateApp` waits for the first navigation (which uses the snapshot and loads lazy components), turns hydration on (`enableHydration` from `@surgijs/core/hydrate`) and then runs `app`, a dynamic import of the module that defines the components. They adopt the server markup as described in [SSR and hydration](/guide/ssr). The module wraps its view in the provider:

```tsx
// app-element.tsx
import { defineComponent } from '@surgijs/core';
import { RouterProvider } from '@surgijs/router/core';
import { router } from './client';
import { App } from './app';

defineComponent('x-app', () => (
  <RouterProvider router={router}>
    <App />
  </RouterProvider>
));
```

The snapshot is used for the first navigation only, and only when its URL equals the one the browser starts at. The store restores its remotes with `store.hydrate` and counts them as fresh for five seconds, so mounting a component does not fetch what the server loaded (see [Store: dehydrate and hydrate](/guide/store#dehydrate-and-hydrate)).

For React, Vue and the other frameworks, create the router and snapshot the same way and use the framework's own server renderer and hydration (`renderToString`, `hydrateRoot`, `createSSRApp`, …) around `RouterProvider` or the plugin.

## Bindings

Every adapter offers the same pieces: provide the router, render the matched route (`Outlet`), read state reactively, and link.

### SurgiJS: `@surgijs/router/core`

```tsx
import { Outlet, RouterProvider, useBeforeLeave, useIsActive, useLoaderData, useLocation, useParams, useQuery, useRouter } from '@surgijs/router/core';

const User = () => {
  const params = useParams(userRoute); // Accessor, typed by the route
  const data = useLoaderData<{ name: string }>();
  return <h2>{data()?.name} ({params().id})</h2>;
};
```

Hooks return accessors and end with the owner (the component). `useMatch` gives the match at the depth of the calling component, `useIsPending` the pending flag, `useHref(to)` an `href`. `fromRouter(router, selector)` turns any selector into an accessor. `<Outlet fallback={…} />` renders the route at its depth. Links are plain anchors; the router intercepts their clicks (see [Links](#links)):

```tsx
const router = useRouter();
<a href={router.href('/users/7')}>Seven</a>;
```

### React: `@surgijs/router/react`

```tsx
import { Link, Outlet, RouterProvider, useLoaderData, useParams } from '@surgijs/router/react';

<RouterProvider router={router} />;

function User() {
  const { id } = useParams(userRoute);
  const data = useLoaderData<{ name: string }>();
  return <h2>{data?.name}</h2>;
}

<Link to={userRoute} params={{ id: 7 }} query={{ page: 2 }} activeClass="on">Seven</Link>;
```

`Link` renders a real `<a href>`, navigates on a plain click, leaves modified clicks, `target`, `download` and `rel="external"` to the browser, and takes `replace`, `state`, `activeClass`, `exact` and `prefetch` (loads lazy components on hover or focus). With a route as `to` it checks `params` and `query` against the route's types. Hooks: `useRouter`, `useRouterState(selector)`, `useLocation`, `useParams`, `useQuery`, `useSearch` (`[query, setQuery]`), `useMatch`, `useLoaderData`, `useIsPending`, `useIsActive`, `useBeforeLeave`, `useNavigate`. They use `useSyncExternalStore`, so they work with concurrent rendering and server rendering. An `Outlet` throws a failure that has no `errorComponent`, which an error boundary catches.

### Vue: `@surgijs/router/vue`

```ts
import { createRouterPlugin, RouterView, useLoaderData, useParams } from '@surgijs/router/vue';

createApp(App).use(createRouterPlugin(router)).mount('#app');
// template: <RouterLink to="/users/7" active-class="on">Seven</RouterLink> <RouterView />
```

`createRouterPlugin` provides the router and registers `RouterView` and `RouterLink` globally. The composables (`useLocation`, `useParams`, `useQuery`, `useMatch`, `useLoaderData`, `useIsPending`, `useIsActive`, `useBeforeLeave`) return `Readonly<ShallowRef<T>>` that end with the effect scope; `fromRouter(router, selector, { equals, scope })` is the general form. Without the plugin, `app.provide(routerKey, router)` provides the router.

### Svelte: `@surgijs/router/svelte`

The adapter does not import Svelte. Each function returns a store, so `$value` works:

```svelte
<script lang="ts">
  import { fromLoaderData, fromParams } from '@surgijs/router/svelte';
  import { router } from './router';

  const params = fromParams(router);
  const data = fromLoaderData(router);
</script>
<h2>{$data?.name} ({$params.id})</h2>
```

`fromOutlet(router, level)` gives what the outlet at `level` renders: `{ component, props, next, error? }`. An `Outlet.svelte` is a few lines:

```svelte
<script lang="ts">
  import { getContext, setContext } from 'svelte';
  import { fromOutlet } from '@surgijs/router/svelte';
  import { router } from './router';

  const level: number = getContext('router-level') ?? 0;
  setContext('router-level', level + 1);
  const view = fromOutlet(router, level);
</script>
{#if $view?.component}
  <svelte:component this={$view.component} {...$view.props} />
{/if}
```

The `link` action (`<a href="/x" use:link={{ router }}>`) navigates on a plain click; it is not needed while the router intercepts clicks, which is the default for browser histories.

### Angular: `@surgijs/router/angular`

Angular 19 or newer. The adapter returns signals and has no components, so it works with any Angular compiler setup:

```ts
import { injectLoaderData, injectOutlet, injectParams, provideRouter } from '@surgijs/router/angular';

bootstrapApplication(App, { providers: [provideRouter(router)] });

const LEVEL = new InjectionToken<number>('router-level');

@Component({
  selector: 'app-outlet',
  imports: [NgComponentOutlet],
  template: `@if (view(); as v) { <ng-container *ngComponentOutlet="v.component; inputs: v.inputs; injector: child" /> }`,
})
export class Outlet {
  level = inject(LEVEL, { optional: true }) ?? 0;
  view = injectOutlet(this.level);
  child = Injector.create({ providers: [{ provide: LEVEL, useValue: this.level + 1 }], parent: inject(Injector) });
}

@Component({ template: `{{ data()?.name }} ({{ params().id }})` })
class User {
  data = injectLoaderData<{ name: string }>();
  params = injectParams(userRoute);
}
```

Also `injectRouter`, `injectLocation`, `injectQuery`, `injectIsPending`, `injectBeforeLeave` and `fromRouter(router, selector, { equals, destroyRef })`. The signals end with the injection context's `DestroyRef`. `injectOutlet(level)` gives `{ component, inputs, next, error? }`; the `LEVEL` token above nests outlets, as context does in the Svelte example.

## Links

Unless `intercept: false` is set, a router on a browser history turns clicks on `<a href>` into navigations, through open shadow roots as well (the anchor is found in the event's composed path). The browser keeps:

- clicks with a modifier key or a button other than the main one;
- anchors with `target` (other than `_self`), `download`, `rel="external"` or `data-native`;
- URLs outside the router (another origin, or outside `base`, or with another hash prefix).

`data-replace` on the anchor replaces the current entry; an `<a>` without `href` is not a link. `interceptLinks(router, target)` is the same handler for a target other than `document`; it returns a function that removes it. A memory history does not intercept unless `intercept: true` is set, and then only same-origin URLs.

## API

| Export | |
| --- | --- |
| `createRouter(options)` | `routes`, `history`, `base`, `url`, `store`, `storeKey`, `strictQuery`, `caseSensitive`, `canonical`, `intercept`, `scroll`, `snapshot` |
| `defineRoute(def)`, `defineRoutes(list)` | typed route and list |
| `redirect(to, init)` | from a guard, `redirect` or `load` |
| `p` | `string`, `number`, `int`, `boolean`, `enum`, `array`, `json`, `custom` |
| `slashHistory`, `hashHistory`, `memoryHistory` | history drivers |
| `matchPath(pattern, path)`, `parseQuery`, `stringifyQuery` | helpers |
| `interceptLinks`, `autoScroll` | links and scroll |
| `readSnapshot(id?)`, `serializeSnapshot(snapshot, id?)` | the snapshot in the page |
| `@surgijs/router/server` | `withRouter`, `stateScript`, `routerResponse` |

The router: `get`, `subscribe`, `navigate`, `push`, `replace`, `back`, `forward`, `go`, `setQuery`, `href`, `resolve`, `isActive`, `prefetch`, `beforeEach`, `afterEach`, `beforeLeave`, `ready`, `snapshot`, `destroy`.
