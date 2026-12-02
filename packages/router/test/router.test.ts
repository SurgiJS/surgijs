import { describe, expect, it, vi } from 'vitest';
import { createRouter, defineRoute, memoryHistory, redirect, type RouteDef } from '@surgijs/router';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const make = (routes: RouteDef[], url = '/', extra: Partial<Parameters<typeof createRouter>[0]> = {}) =>
  createRouter({ routes, history: memoryHistory(url), ...extra });

describe('matching', () => {
  const routes: RouteDef[] = [
    { path: '/', component: 'home' },
    { path: '/users/new', component: 'new' },
    { path: '/users/:id', component: 'user' },
    { path: '/files/*rest', component: 'files' },
    { path: '/*all', component: 'missing' },
  ];

  it('prefers static over param over splat', () => {
    expect(make(routes, '/users/new').get().route?.component).toBe('new');
    expect(make(routes, '/users/9').get().route?.component).toBe('user');
    expect(make(routes, '/files/a/b').get().route?.component).toBe('files');
    expect(make(routes, '/nope').get().route?.component).toBe('missing');
  });

  it('answers 404 with no route and reports params', () => {
    const r = make([{ path: '/a' }], '/b');
    expect(r.get().status).toBe(404);
    expect(r.get().matches).toEqual([]);
    expect(make(routes, '/users/9').get().params).toEqual({ id: '9' });
  });

  it('nests routes and gives each level its params', () => {
    const r = make(
      [
        {
          path: '/org/:org',
          component: 'layout',
          children: [
            { path: '', component: 'index' },
            { path: 'repos/:repo', component: 'repo' },
          ],
        },
      ],
      '/org/acme/repos/surgi',
    );
    expect(r.get().matches.map((m) => m.route.component)).toEqual(['layout', 'repo']);
    expect(r.get().params).toEqual({ org: 'acme', repo: 'surgi' });
    expect(make([{ path: '/o', component: 'l', children: [{ path: '', component: 'i' }] }], '/o').get().matches.map((m) => m.route.component)).toEqual(['l', 'i']);
  });

  it('attaches a route to a parent by reference', () => {
    const layout: RouteDef = { path: '/app', component: 'layout' };
    const page = defineRoute({ path: 'page', parent: layout, component: 'page' });
    const r = make([layout, page], '/app/page');
    expect(r.get().matches.map((m) => m.route.component)).toEqual(['layout', 'page']);
  });
});

describe('navigation', () => {
  const routes: RouteDef[] = [{ path: '/' }, { path: '/a' }, { path: '/b/:id' }, { path: '/c' }];

  it('pushes and replaces history entries', async () => {
    const r = make(routes);
    await r.navigate('/a');
    await r.replace('/c');
    expect(r.history.read().url).toBe('/c');
    r.back();
    await tick();
    expect(r.get().path).toBe('/');
    r.forward();
    await tick();
    expect(r.get().path).toBe('/c');
  });

  it('navigates by route with params, query and hash', async () => {
    const b = defineRoute({ path: '/b/:id' });
    const r = make([...routes.slice(0, 2), b]);
    await r.navigate(b, { params: { id: 5 }, query: { x: '1' }, hash: 'top' });
    expect(r.get().url).toBe('/b/5?x=1#top');
    expect(r.href(b, { params: { id: 'q' } })).toBe('/b/q');
  });

  it('resolves relative targets', async () => {
    const r = make([{ path: '/a/b' }, { path: '/a' }, { path: '/a/b/c' }], '/a/b');
    await r.navigate('c');
    expect(r.get().path).toBe('/a/b/c');
    await r.navigate('../..');
    expect(r.get().path).toBe('/a');
  });

  it('changes only the hash without a new match', async () => {
    const load = vi.fn(() => 1);
    const r = make([{ path: '/', load }]);
    await r.navigate('#x');
    expect(r.get().hash).toBe('#x');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('sets the query by patch and keeps other keys', async () => {
    const r = make([{ path: '/' }], '/?a=1&b=2');
    await r.setQuery({ a: undefined, c: '3' });
    expect(r.get().search).toBe('?b=2&c=3');
  });

  it('refuses a URL outside the router', () => {
    const r = make([{ path: '/' }]);
    expect(() => r.resolve('https://example.com/x')).toThrow(/outside the router/);
  });

  it('isActive tells prefix from exact', async () => {
    const r = make([{ path: '/a/b' }, { path: '/a' }], '/a/b');
    expect(r.isActive('/a')).toBe(true);
    expect(r.isActive('/a', { exact: true })).toBe(false);
    expect(r.isActive('/a/b', { exact: true })).toBe(true);
    expect(r.isActive('/ab')).toBe(false);
  });

  it('keeps state with the entry', async () => {
    const r = make([{ path: '/' }, { path: '/a' }]);
    await r.navigate('/a', { state: { from: 'test' } });
    expect(r.get().state).toEqual({ from: 'test' });
    expect(r.history.read().state).toEqual({ from: 'test' });
  });
});

describe('subscriptions', () => {
  it('calls listeners only when the selected value changes', async () => {
    const r = make([{ path: '/' }, { path: '/a' }, { path: '/b' }]);
    const paths = vi.fn();
    const hashes = vi.fn();
    r.subscribe((s) => s.path, paths);
    r.subscribe((s) => s.hash, hashes);
    await r.navigate('/a');
    await r.navigate('/b');
    expect(paths).toHaveBeenCalledTimes(2);
    expect(hashes).not.toHaveBeenCalled();
  });

  it('keeps params and data references when equal', async () => {
    const r = make([{ path: '/u/:id', load: () => ({ n: 1 }) }], '/u/1?a=1');
    const before = r.get();
    await r.navigate('/u/1?a=1&z=2');
    expect(r.get().params).toBe(before.params);
  });
});

describe('guards', () => {
  it('blocks, redirects and passes', async () => {
    const r = make([
      { path: '/' },
      { path: '/open' },
      { path: '/closed', beforeEnter: () => false },
      { path: '/private', beforeEnter: () => redirect('/login') },
      { path: '/str', beforeEnter: () => '/open' },
      { path: '/login' },
    ]);
    expect((await r.navigate('/closed')).type).toBe('blocked');
    expect(r.get().path).toBe('/');
    await r.navigate('/private');
    expect(r.get().path).toBe('/login');
    await r.navigate('/str');
    expect(r.get().path).toBe('/open');
  });

  it('runs beforeEach before route guards and supports async guards', async () => {
    const order: string[] = [];
    const r = make([
      { path: '/' },
      {
        path: '/x',
        beforeEnter: async () => {
          order.push('route');
        },
      },
    ]);
    r.beforeEach(async () => {
      order.push('each');
    });
    await r.navigate('/x');
    expect(order).toEqual(['each', 'route']);
  });

  it('redirects from a route definition', async () => {
    const r = make([{ path: '/old', redirect: '/new' }, { path: '/new' }], '/old');
    expect(r.get().path).toBe('/new');
    expect(r.get().redirect).toEqual({ from: '/old', status: 302 });
  });

  it('reports the status of a redirect', async () => {
    const r = make([{ path: '/old', beforeEnter: () => redirect('/new', 301) }, { path: '/new' }], '/old');
    expect(r.get().redirect?.status).toBe(301);
  });

  it('stops redirect loops', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = make([{ path: '/a', redirect: '/b' }, { path: '/b', redirect: '/a' }], '/a');
    await expect(r.ready()).rejects.toThrow(/too many redirects/);
    error.mockRestore();
  });

  it('asks leave guards and can stay', async () => {
    const r = make([{ path: '/' }, { path: '/a' }]);
    let allow = false;
    r.beforeLeave(() => allow);
    expect((await r.navigate('/a')).type).toBe('blocked');
    allow = true;
    expect((await r.navigate('/a')).type).toBe('done');
  });

  it('puts the URL back when a leave guard blocks back', async () => {
    const r = make([{ path: '/' }, { path: '/a' }, { path: '/b' }]);
    await r.navigate('/a');
    await r.navigate('/b');
    r.beforeLeave(() => false);
    r.back();
    await tick();
    expect(r.get().path).toBe('/b');
    expect(r.history.read().url).toBe('/b');
  });

  it('cancels a navigation another one replaced', async () => {
    let release!: () => void;
    const r = make([{ path: '/' }, { path: '/slow', beforeEnter: () => new Promise<void>((res) => (release = res)) }, { path: '/fast' }]);
    const slow = r.navigate('/slow');
    expect(r.get().isPending).toBe(true);
    expect(r.get().pending).toBe('/slow');
    const fast = r.navigate('/fast');
    release();
    expect((await slow).type).toBe('cancelled');
    expect((await fast).type).toBe('done');
    expect(r.get().path).toBe('/fast');
    expect(r.get().isPending).toBe(false);
  });
});

describe('load and lazy', () => {
  it('runs loaders of all levels in parallel and stores the data by depth', async () => {
    const order: string[] = [];
    const r = make(
      [
        {
          path: '/a',
          load: async () => (order.push('a'), 'A'),
          children: [{ path: 'b', load: async () => (order.push('b'), 'B') }],
        },
      ],
      '/',
    );
    await r.navigate('/a/b');
    expect(order).toEqual(['a', 'b']);
    expect(r.get().data).toEqual(['A', 'B']);
  });

  it('reuses the data of a level whose params did not change', async () => {
    const outer = vi.fn(() => 'outer');
    const inner = vi.fn((ctx) => ctx.params.id);
    const r = make([{ path: '/', load: outer, children: [{ path: 'u/:id', load: inner }] }], '/u/1');
    await r.navigate('/u/2');
    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).toHaveBeenCalledTimes(2);
    expect(r.get().data).toEqual(['outer', '2']);
  });

  it('loads lazy components, takes the default export and loads each once', async () => {
    const lazy = vi.fn(async () => ({ default: 'Lazy' }));
    const r = make([{ path: '/' }, { path: '/l', lazy }]);
    await r.navigate('/l');
    expect(r.get().route?.component).toBe('Lazy');
    await r.navigate('/');
    await r.navigate('/l');
    expect(lazy).toHaveBeenCalledTimes(1);
  });

  it('prefetches lazy components', async () => {
    const lazy = vi.fn(async () => 'C');
    const r = make([{ path: '/' }, { path: '/l', lazy }]);
    await r.prefetch('/l');
    expect(lazy).toHaveBeenCalledTimes(1);
    await r.navigate('/l');
    expect(lazy).toHaveBeenCalledTimes(1);
  });

  it('passes an abort signal that ends when another navigation starts', async () => {
    let signal!: AbortSignal;
    const r = make([{ path: '/' }, { path: '/slow', load: (ctx) => ((signal = ctx.signal), new Promise(() => {})) }, { path: '/x' }]);
    void r.navigate('/slow');
    await tick();
    await r.navigate('/x');
    expect(signal.aborted).toBe(true);
  });

  it('turns a redirect thrown from load into a redirect', async () => {
    const r = make([{ path: '/' }, { path: '/p', load: () => { throw redirect('/login'); } }, { path: '/login' }]);
    await r.navigate('/p');
    expect(r.get().path).toBe('/login');
  });

  it('commits a failure as a 500 at the nearest error component', async () => {
    const r = make([
      {
        path: '/',
        errorComponent: 'OuterError',
        children: [{ path: 'x', load: () => Promise.reject(new Error('boom')), component: 'X' }],
      },
    ]);
    await r.navigate('/x');
    expect(r.get().status).toBe(500);
    expect(r.get().error).toMatchObject({ level: 1, at: 0 });
    expect((r.get().error!.error as Error).message).toBe('boom');
    await r.navigate('/');
  });

  it('uses the status of the route', async () => {
    expect(make([{ path: '/gone', status: 410 }], '/gone').get().status).toBe(410);
  });
});

describe('canonical URLs', () => {
  it('drops defaults and invalid values', async () => {
    const { p } = await import('@surgijs/router');
    const route = defineRoute({ path: '/l', query: { page: p.int({ default: 1 }) } });
    const r = make([route], '/l?page=1&page=1', { canonical: true });
    await r.ready();
    expect(r.history.read().url).toBe('/l');
    await r.navigate('/l?page=x');
    expect(r.history.read().url).toBe('/l');
  });
});

describe('afterEach and scroll', () => {
  it('runs hooks with the new and previous state', async () => {
    const r = make([{ path: '/' }, { path: '/a' }]);
    const hook = vi.fn();
    r.afterEach(hook);
    await r.navigate('/a');
    expect(hook.mock.calls[0]![0].path).toBe('/a');
    expect(hook.mock.calls[0]![1].path).toBe('/');
  });

  it('calls scroll for navigations but not for the first one', async () => {
    const scroll = vi.fn();
    const r = make([{ path: '/' }, { path: '/a' }], '/', { scroll });
    await r.ready();
    expect(scroll).not.toHaveBeenCalled();
    await r.navigate('/a');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.calls[0]![2]).toEqual({ pop: false });
  });
});

describe('destroy', () => {
  it('stops reacting to history', async () => {
    const r = make([{ path: '/' }, { path: '/a' }]);
    await r.navigate('/a');
    r.destroy();
    r.history.go(-1);
    await tick();
    expect(r.get().path).toBe('/a');
  });
});
