# Routing

SurgiJS does not ship a router package. Components are standard custom elements, so routing comes from the host application or from a few lines on top of `@surgijs/store`. Pick the option that matches how the app is built:

| App | Router | Where to read |
| --- | --- | --- |
| Astro | Astro file-based routes; `<ClientRouter />` for client navigation | [Astro](./astro#page-transitions) |
| Next.js App Router | Next.js file-based routes and `next/link` | [Next.js](./nextjs) |
| Single-page app (Vite) | The URL as store state: `syncLocation` plus `Switch` / `Match` | this page |

## Multi-page apps

With Astro or Next.js the framework matches URLs and renders pages; SurgiJS components are islands inside those pages. Astro pages navigate with plain links, and with `<ClientRouter />` the integration expands the declarative shadow roots of the incoming page before the swap, so elements upgrade and hydrate as they do on a full load. See [Astro](./astro#page-transitions).

## Client-side routing in a single-page app

`syncLocation` from `@surgijs/store` keeps a store field in step with `location.pathname` and another with `location.search`:

- changing the field pushes (or replaces) a history entry;
- back and forward buttons update the field;
- the current URL is read into the store when you call it.

The route is then ordinary state: read it in a component with `fromStore` and choose the view with `Switch` / `Match`.

```tsx
// router.ts
import { createStore, syncLocation } from '@surgijs/store';

export const router = createStore({
  path: '/',
  query: {} as Record<string, string>,
});

syncLocation(router, { path: 'path', query: 'query' });

export const navigate = (path: string) => router.set('path', path);
```

```tsx
// app.tsx
import { defineComponent, Match, Switch } from '@surgijs/core';
import { fromStore } from '@surgijs/store/core';
import { navigate, router } from './router';

defineComponent('my-app', () => {
  const path = fromStore(router, (s) => s.path);
  const go = (to: string) => (e: MouseEvent) => {
    e.preventDefault();
    navigate(to);
  };

  return (
    <div>
      <nav>
        <a href="/" onClick={go('/')}>Home</a>
        <a href="/about" onClick={go('/about')}>About</a>
      </nav>
      <Switch fallback={<p>Not found</p>}>
        <Match when={path() === '/'}><h1>Home</h1></Match>
        <Match when={path() === '/about'}><h1>About</h1></Match>
      </Switch>
    </div>
  );
});
```

Links keep their `href`, so the page still works with a middle click or without JavaScript. The server that hosts the app must return the same `index.html` for every route (the "history API fallback" setting of your host or dev server).

### Query parameters

`query` holds `location.search` as a `Record<string, string>`. Setting it pushes a new URL:

```ts
router.set('query', { page: '2' }); // /about?page=2
```

Pass `history: 'replace'` to `syncLocation` for filters and search boxes that should not add a history entry per keystroke.

### Parameters and nested routes

Matching stays with your code. For `/users/42`, split the path in a selector or a [`derived`](../api/store#derived-and-action) value:

```tsx
const userId = fromStore(router, (s) => s.path.match(/^\/users\/(\d+)$/)?.[1]);

<Show when={userId()}>{(id) => <UserPage id={id} />}</Show>;
```

### Loading data for a route

A [`remote`](./store#remote-deps) field can list the route in `deps`, so the request runs when the URL changes and the previous request is aborted:

```ts
const store = createStore({
  path: '/',
  query: {} as Record<string, string>,
  results: remote({
    deps: (get) => [get.path, get.query],
    fetch: async (get, { signal }) => fromResponse(await fetch(`/api${get.path}?${new URLSearchParams(get.query)}`, { signal })),
  }),
});
syncLocation(store, { path: 'path', query: 'query' });
```

`store.prefetch('results')` warms the cache before a navigation, for example on link hover.

## Testing routes

`syncLocation` runs in happy-dom, so a route test sets the URL, mounts the app and clicks a link. See [Testing](./testing).

```tsx
import { fireEvent, render } from '@surgijs/testing';

it('navigates to /about', () => {
  const view = render('my-app');
  fireEvent.click(view.get('a[href="/about"]'));
  expect(view.text()).toContain('About');
  expect(location.pathname).toBe('/about');
});
```
