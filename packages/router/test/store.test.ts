import { describe, expect, it, vi } from 'vitest';
import { createStore, remote } from '@surgijs/store';
import { createRouter, memoryHistory, type RouteDef } from '@surgijs/router';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function setup(routes: (fetch: ReturnType<typeof vi.fn>) => RouteDef[], url = '/', staleTime = 0) {
  const fetch = vi.fn(async (get: any) => ({ id: get('route').params.id as string }));
  const store = createStore({
    route: { path: '/', params: {}, query: {}, hash: '' } as { path: string; params: Record<string, string>; query: Record<string, any>; hash: string },
    user: remote({ deps: (get: any) => get('route').params.id, fetch, staleTime }),
  });
  const router = createRouter({ routes: routes(fetch), history: memoryHistory(url), store });
  return { store, router, fetch };
}

describe('store integration', () => {
  it('keeps the location in the store', async () => {
    const { store, router } = setup(() => [{ path: '/' }, { path: '/u/:id' }]);
    await router.navigate('/u/7?x=1#h');
    expect(store.get().route).toEqual({ path: '/u/7', params: { id: '7' }, query: { x: '1' }, hash: '#h' });
  });

  it('throws when the store has no route field', () => {
    const store = createStore({ a: 1 });
    expect(() => createRouter({ routes: [], history: memoryHistory('/'), store })).toThrow(/route/);
  });

  it('waits for preloaded remotes before it commits', async () => {
    const { store, router, fetch } = setup(() => [{ path: '/' }, { path: '/u/:id', preload: ['user'] }]);
    const nav = router.navigate('/u/3');
    expect(router.get().path).toBe('/');
    await nav;
    expect(router.get().path).toBe('/u/3');
    expect(store.get().user).toEqual({ id: '3' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps preloaded remotes loaded while the route is shown, and releases them after leaving', async () => {
    const { store, router, fetch } = setup(() => [{ path: '/' }, { path: '/u/:id', preload: ['user'] }]);
    await router.navigate('/u/3');
    expect(store.status('user').isActive).toBe(true);
    // Mounting a view that reads the remote does not fetch again while the route holds it.
    const stop = store.subscribe((s) => s.user, () => {});
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    stop();
    await router.navigate('/');
    expect(store.status('user').isActive).toBe(false);
  });

  it('reverts the store route when a navigation is blocked', async () => {
    const { store, router } = setup(() => [{ path: '/' }, { path: '/u/:id', preload: ['user'], beforeEnter: undefined }]);
    router.beforeLeave(() => false);
    await router.navigate('/u/1');
    expect(store.get().route.path).toBe('/');
  });
});

describe('snapshot', () => {
  it('moves load results and store data to the next router so nothing loads twice', async () => {
    const load = vi.fn(async () => 'data');
    const routes = (fetch: ReturnType<typeof vi.fn>): RouteDef[] => [{ path: '/u/:id', preload: ['user'], load }];
    const server = setup(routes, '/u/5');
    await server.router.ready();
    const snapshot = JSON.parse(JSON.stringify(server.router.snapshot()));
    expect(snapshot.url).toBe('/u/5');
    expect(snapshot.data).toEqual(['data']);

    load.mockClear();
    const fetch = vi.fn(async () => ({ id: '5' }));
    const store = createStore({
      route: { path: '/', params: {}, query: {}, hash: '' } as any,
      user: remote({ deps: (get: any) => get('route').params.id, fetch }),
    });
    const client = createRouter({ routes: routes(fetch), history: memoryHistory('/u/5'), store, snapshot });
    await client.ready();
    expect(load).not.toHaveBeenCalled();
    expect(client.get().data).toEqual(['data']);
    expect(store.get().user).toEqual({ id: '5' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ignores a snapshot for another URL', async () => {
    const load = vi.fn(async () => 'fresh');
    const r = createRouter({ routes: [{ path: '/a', load }], history: memoryHistory('/a'), snapshot: { url: '/b', data: ['old'] } });
    await r.ready();
    expect(r.get().data).toEqual(['fresh']);
  });
});
