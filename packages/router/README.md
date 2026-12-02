# @surgijs/router

A small router that does not depend on a UI library: typed path and query parameters, nested and lazy routes, guards and redirects, data loading, slash, hash and memory history, SSR with a hydration snapshot, and integration with [`@surgijs/store`](../store). Adapters for SurgiJS, React, Vue, Svelte and Angular.

```bash
npm i @surgijs/router
```

```tsx
import { createRouter, defineRoute, p } from '@surgijs/router';
import { Outlet, RouterProvider } from '@surgijs/router/core';

const user = defineRoute({
  path: 'users/:id',
  params: { id: p.int() },
  query: { tab: p.enum(['posts', 'likes'], { default: 'posts' }) },
  lazy: () => import('./user'),
  load: ({ params, signal }) => fetchUser(params.id, signal),
  preload: ['posts'], // store remotes loaded before the page shows
});

const router = createRouter({
  store,
  routes: [{ path: '/', component: Layout, children: [{ path: '', component: Home }, user] }],
});

router.navigate(user, { params: { id: 7 }, query: { tab: 'likes' } }); // /users/7?tab=likes

export const App = () => <RouterProvider router={router} />;
```

| Entry | |
| --- | --- |
| `@surgijs/router` | `createRouter`, `defineRoute`, `redirect`, `p`, `slashHistory`, `hashHistory`, `memoryHistory`, `interceptLinks`, `autoScroll`, `readSnapshot` |
| `@surgijs/router/core` | SurgiJS: `RouterProvider`, `Outlet`, `useParams`, `useQuery`, `useLoaderData`, `fromRouter`, `hydrateApp`, … |
| `@surgijs/router/server` | `withRouter`, `stateScript`, `routerResponse` |
| `@surgijs/router/react` | `RouterProvider`, `Outlet`, `Link`, hooks |
| `@surgijs/router/vue` | `createRouterPlugin`, `RouterView`, `RouterLink`, composables |
| `@surgijs/router/svelte` | stores and the `link` action |
| `@surgijs/router/angular` | signals and `provideRouter` |

`@surgijs/core`, `@surgijs/store`, `react`, `vue` and `@angular/core` are optional peers: install what you use. The [guide](../../apps/docs/guide/router.md) covers routes, navigation, URL modes, typed parameters, guards, loading, SSR and every adapter.
