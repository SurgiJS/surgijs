import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from '@surgijs/core';
import { disableHydration } from '@surgijs/core/hydrate';
import { renderToString } from '@surgijs/core/server';
import { createStore, remote } from '@surgijs/store';
import { cleanup, render, settle } from '@surgijs/testing';
import { createRouter, memoryHistory, readSnapshot, type RouteDef } from '@surgijs/router';
import { RouterProvider, hydrateApp, useBeforeLeave } from '@surgijs/router/core';
import { routerResponse, stateScript, withRouter } from '@surgijs/router/server';
import * as client from './surgi/app.tsx';
import * as server from './surgi/app.tsx?ssr';

type Mod = typeof client;

const routesFor = (m: Mod, load?: () => unknown): RouteDef[] => [
  {
    path: '/',
    component: m.Layout,
    children: [
      { path: '', component: m.Home },
      { path: 'users/:id', component: m.User, errorComponent: m.Broken, load: load ?? (async () => ({ name: 'Ada' })) },
      { path: 'broken', component: m.Home, errorComponent: m.Broken, load: () => Promise.reject(new Error('nope')) },
    ],
  },
];

afterEach(() => {
  cleanup();
  disableHydration();
  document.head.innerHTML = '';
  document.body.replaceChildren();
});

describe('Outlet and hooks on the client', () => {
  it('renders nested routes, params and loader data, and follows navigation', async () => {
    const router = createRouter({ routes: routesFor(client), history: memoryHistory('/users/7') });
    await router.ready();
    const view = render((() => RouterProvider({ router, children: () => client.App() })) as never);
    flush();
    expect(view.container.querySelector('h2')?.textContent).toBe('user 7');
    expect(view.container.querySelector('.name')?.textContent).toBe('Ada');
    expect(view.container.querySelector('header')?.textContent).toBe('site');

    await router.navigate('/');
    await settle();
    expect(view.container.querySelector('h1')?.textContent).toBe('home');
    expect(view.container.querySelector('h2')).toBeNull();
    expect(view.container.querySelectorAll('header')).toHaveLength(1);

    await router.navigate('/users/8');
    await settle();
    expect(view.container.querySelector('h2')?.textContent).toBe('user 8');
  });

  it('renders the errorComponent of the failing route with the error', async () => {
    const router = createRouter({ routes: routesFor(client), history: memoryHistory('/broken') });
    await router.ready();
    const view = render((() => RouterProvider({ router, children: () => client.App() })) as never);
    flush();
    expect(view.container.querySelector('.error')?.textContent).toBe('failed: nope');
    expect(router.get().status).toBe(500);
  });

  it('renders the fallback of an outlet with no route at its depth', async () => {
    const router = createRouter({ routes: [{ path: '/solo', component: client.Layout }], history: memoryHistory('/solo') });
    await router.ready();
    const view = render((() => RouterProvider({ router })) as never);
    flush();
    expect(view.container.querySelector('main p')?.textContent).toBe('empty');
  });

  it('renders the routes when the provider has no children', async () => {
    const router = createRouter({ routes: routesFor(client), history: memoryHistory('/') });
    const view = render((() => RouterProvider({ router })) as never);
    flush();
    expect(view.container.querySelector('h1')?.textContent).toBe('home');
  });

  it('removes a leave guard registered by a component when it is destroyed', async () => {
    const router = createRouter({ routes: [{ path: '/' }, { path: '/a' }], history: memoryHistory('/') });
    const view = render((() => RouterProvider({ router, children: () => (useBeforeLeave(() => false), null) })) as never);
    expect((await router.navigate('/a')).type).toBe('blocked');
    view.unmount();
    expect((await router.navigate('/a')).type).toBe('done');
  });
});

describe('server rendering', () => {
  const ssr = async (url: string, load?: () => unknown) => {
    const router = createRouter({ routes: routesFor(server as unknown as Mod, load), url });
    await router.ready();
    const html = renderToString('x-app', withRouter(router, server.App as never) as never);
    return { router, html };
  };

  it('renders the matched routes with loader data', async () => {
    const { html, router } = await ssr('/users/7');
    expect(html).toContain('<h2>user 7</h2>');
    expect(html).toContain('<p class="name">Ada</p>');
    expect(html).toContain('<header>site</header>');
    expect(html).toContain('href="/users/7"');
    expect(router.get().status).toBe(200);
  });

  it('renders an error component and answers 500', async () => {
    const { html, router } = await ssr('/broken');
    expect(html).toContain('failed: nope');
    expect(routerResponse(router, html).status).toBe(500);
  });

  it('answers with the status and location of a redirect', async () => {
    const router = createRouter({ routes: [{ path: '/old', redirect: '/new' }, { path: '/new' }], url: '/old' });
    await router.ready();
    const res = routerResponse(router, '');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/new');
  });

  it('writes the snapshot into a script that cannot break out of its element', async () => {
    const { router } = await ssr('/users/7', async () => ({ name: '</script><b>x' }));
    const script = stateScript(router);
    expect(script.startsWith('<script type="application/json" id="__SURGI_DATA__">')).toBe(true);
    expect(script.slice(script.indexOf('>') + 1, -'</script>'.length)).not.toContain('<');
    document.body.innerHTML = script;
    expect(readSnapshot()).toMatchObject({ url: '/users/7', data: [null, { name: '</script><b>x' }] });
  });
});

describe('hydration', () => {
  it('starts the client with the data the server sent: no load, no fetch', async () => {
    const fetchUser = vi.fn(async () => ({ name: 'Ada' }));
    const make = () =>
      createStore({
        route: { path: '/', params: {}, query: {}, hash: '' } as { path: string; params: Record<string, string>; query: Record<string, string>; hash: string },
        user: remote({ deps: (get: any) => get('route').params.id, fetch: fetchUser }),
      });
    const load = vi.fn(async () => ({ name: 'Ada' }));
    const routes = (m: Mod): RouteDef[] => [{ path: '/users/:id', component: m.User, preload: ['user'], load }];

    const store = make();
    const serverRouter = createRouter({ routes: routes(server as unknown as Mod), url: '/users/3', store });
    await serverRouter.ready();
    document.body.innerHTML = stateScript(serverRouter);
    expect(fetchUser).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);

    const clientStore = make();
    const clientRouter = createRouter({ routes: routes(client), history: memoryHistory('/users/3'), store: clientStore, snapshot: readSnapshot() });
    const app = vi.fn();
    await hydrateApp({ router: clientRouter, app });
    expect(app).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchUser).toHaveBeenCalledTimes(1);
    expect(clientRouter.get().data).toEqual([{ name: 'Ada' }]);
    const stop = clientStore.subscribe((s) => s.user, () => {});
    expect(fetchUser).toHaveBeenCalledTimes(1);
    stop();
  });
});
