import { describe, expect, it, vi } from 'vitest';
import { createStore, remote } from '@surgijs/store';
import { createRouter, matchPath, memoryHistory, redirect, type RouteDef } from '@surgijs/router';
import { routerResponse } from '@surgijs/router/server';
import { buildPath, parsePattern, resolveUrl, splitUrl } from '../src/path';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const make = (routes: RouteDef[], url = '/', extra: Partial<Parameters<typeof createRouter>[0]> = {}) =>
  createRouter({ routes, history: memoryHistory(url), ...extra });

describe('open redirects', () => {
  it('refuses targets that browsers read as another origin', () => {
    const from = splitUrl('/a');
    for (const to of ['//evil.example', '/\\evil.example', '\\\\evil.example', '\\evil.example']) {
      expect(() => resolveUrl(to, from)).toThrow(/leaves the site/);
    }
  });

  it('never answers with a Location that leaves the site', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const login = make([{ path: '/login', beforeEnter: ({ query }) => redirect(String(query.next)) }, { path: '/*all' }], '/login?next=//evil.example');
    await expect(login.ready()).rejects.toThrow(/leaves the site/);
    error.mockRestore();

    const r = createRouter({ routes: [{ path: '/old', redirect: '/new' }, { path: '/*all' }], url: '//evil.example/old' });
    await r.ready();
    expect(r.get().path).toBe('/evil.example/old');
    expect(routerResponse(r, '').headers.get('location')).toBeNull();
  });
});

describe('guards that throw', () => {
  it('stop the route from loading anything', async () => {
    const load = vi.fn(async () => 'secret');
    const lazy = vi.fn(async () => 'C');
    const r = make([{ path: '/' }, { path: '/p', beforeEnter: () => Promise.reject(new Error('auth down')), load, lazy }]);
    await r.navigate('/p');
    expect(load).not.toHaveBeenCalled();
    expect(lazy).not.toHaveBeenCalled();
    expect(r.get().status).toBe(500);
    expect(r.get().data).toEqual([undefined]);
    expect((r.get().error!.error as Error).message).toBe('auth down');
  });

  it('a superseded navigation whose guard rejects neither loads nor writes the store', async () => {
    let reject!: (e: unknown) => void;
    const load = vi.fn(() => 'p');
    const store = createStore({ route: { path: '/', params: {}, query: {}, hash: '' }, x: remote({ deps: () => 1, fetch: async () => 1 }) });
    const r = make([{ path: '/' }, { path: '/b' }, { path: '/p', beforeEnter: () => new Promise((_, rj) => (reject = rj)), load, preload: ['x'] }], '/', { store });
    const slow = r.navigate('/p');
    await r.navigate('/b');
    reject(new Error('late'));
    expect((await slow).type).toBe('cancelled');
    await tick();
    expect(load).not.toHaveBeenCalled();
    expect(store.get().route.path).toBe('/b');
  });
});

describe('blocked back and forward', () => {
  it('returns to the committed entry after several steps', async () => {
    const r = make([{ path: '/a' }, { path: '/b' }, { path: '/c' }], '/a');
    await r.navigate('/b');
    await r.navigate('/c');
    r.beforeLeave(async () => false);
    r.history.go(-1);
    r.history.go(-1);
    await tick();
    expect(r.get().url).toBe('/c');
    expect(r.history.read().url).toBe('/c');
  });
});

describe('superseded navigations', () => {
  it('settle and release their remotes even when load ignores the signal', async () => {
    const store = createStore({ route: { path: '/', params: {}, query: {}, hash: '' }, x: remote({ deps: () => 1, fetch: async () => 1 }) });
    const r = make([{ path: '/' }, { path: '/b' }, { path: '/p', preload: ['x'], load: () => new Promise(() => {}) }], '/', { store });
    const slow = r.navigate('/p');
    await tick();
    expect(store.status('x').isActive).toBe(true);
    await r.navigate('/b');
    expect((await slow).type).toBe('cancelled');
    expect(store.status('x').isActive).toBe(false);
  });
});

describe('afterEach', () => {
  it('a throwing hook does not undo the navigation or stop the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const scroll = vi.fn();
    const second = vi.fn();
    const r = make([{ path: '/' }, { path: '/a' }], '/', { scroll });
    r.afterEach(() => {
      throw new Error('hook');
    });
    r.afterEach(second);
    expect((await r.navigate('/a')).type).toBe('done');
    expect(second).toHaveBeenCalled();
    expect(scroll).toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('hash-only changes', () => {
  it('do not ask leave guards', async () => {
    const r = make([{ path: '/' }]);
    r.beforeLeave(() => false);
    expect((await r.navigate('#x')).type).toBe('done');
  });
});

describe('path spelling', () => {
  it('is the same however the page was opened', async () => {
    const a = make([{ path: '/t/:tag' }], '/t/café');
    const b = make([{ path: '/t/:tag' }], '/t/caf%C3%A9');
    expect(a.get().path).toBe('/t/caf%C3%A9');
    expect(b.get().path).toBe('/t/caf%C3%A9');
    expect(a.get().params).toEqual({ tag: 'café' });
    expect(a.isActive('/t/café')).toBe(true);
    expect(b.isActive('/t/café')).toBe(true);
    await a.navigate('/t/café');
    expect(a.history.read().url).toBe('/t/caf%C3%A9');
  });

  it('isActive follows caseSensitive', () => {
    expect(make([{ path: '/About' }], '/About').isActive('/about')).toBe(true);
    expect(make([{ path: '/About' }], '/About', { caseSensitive: true }).isActive('/about')).toBe(false);
  });

  it('keeps %2F in a splat parameter and writes it back', () => {
    expect(matchPath('/files/*rest', '/files/a%2Fb/c')).toEqual({ rest: 'a%2Fb/c' });
    expect(buildPath(parsePattern('/files/*rest'), { rest: 'a%2Fb/c' })).toBe('/files/a%2Fb/c');
  });
});

describe('memory history', () => {
  it('ignores other origins when it intercepts', () => {
    const h = memoryHistory('/');
    expect(h.fromHref(new URL('https://elsewhere.example/x'))).toBeNull();
  });
});
