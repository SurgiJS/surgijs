import { describe, expect, it, vi } from 'vitest';
import { createStore, remote } from '@surgijs/store';

const def = () => ({
  id: 1,
  theme: 'dark',
  user: remote({
    deps: (get) => get('id'),
    fetch: async (get) => ({ id: get('id') as number }),
  }),
});

describe('dehydrate / hydrate', () => {
  it('moves loaded remotes with their deps to another store', async () => {
    const server = createStore(def());
    await server.prefetch('user');
    const snap = server.dehydrate();
    expect(snap).toEqual({ remote: { user: { data: { id: 1 }, key: 1, updatedAt: expect.any(Number) } } });

    const client = createStore(def());
    client.hydrate(JSON.parse(JSON.stringify(snap)));
    expect(client.get().user).toEqual({ id: 1 });
    expect(client.status('user').isSuccess).toBe(true);
    expect(client.status('user').deps).toBe(1);
  });

  it('does not fetch on mount while the hydrated data is fresh, even with staleTime 0', async () => {
    const fetch = vi.fn(async (get: (k: 'id') => unknown) => ({ id: get('id') as number }));
    const make = () => createStore({ id: 1, user: remote({ deps: (get) => get('id'), fetch }) });
    const server = make();
    await server.prefetch('user');
    fetch.mockClear();

    const client = make();
    client.hydrate(server.dehydrate());
    const stop = client.subscribe((s) => s.user, () => {});
    expect(fetch).not.toHaveBeenCalled();
    stop();
  });

  it('fetches again once freshFor has passed or the deps differ', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn(async (get: (k: 'id') => unknown) => ({ id: get('id') as number }));
      const make = () => createStore({ id: 1, user: remote({ deps: (get) => get('id'), fetch }) });
      const server = make();
      await server.prefetch('user');
      fetch.mockClear();

      const client = make();
      client.hydrate(server.dehydrate(), { freshFor: 1000 });
      vi.advanceTimersByTime(1500);
      client.subscribe((s) => s.user, () => {});
      expect(fetch).toHaveBeenCalledTimes(1);

      const other = make();
      other.hydrate(server.dehydrate());
      fetch.mockClear();
      other.set('id', 2);
      other.subscribe((s) => s.user, () => {});
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips remotes that were not loaded and fields that do not exist', async () => {
    const server = createStore(def());
    expect(server.dehydrate().remote).toEqual({});
    const client = createStore({ id: 1 });
    expect(() => client.hydrate({ remote: { gone: { data: 1, key: 1, updatedAt: 0 } }, sync: { missing: 1 } })).not.toThrow();
  });

  it('includes the sync fields asked for', () => {
    const store = createStore(def());
    expect(store.dehydrate().sync).toBeUndefined();
    expect(store.dehydrate({ sync: ['theme'] }).sync).toEqual({ theme: 'dark' });
    expect(store.dehydrate({ sync: true }).sync).toEqual({ id: 1, theme: 'dark' });

    const client = createStore(def());
    client.hydrate({ remote: {}, sync: { theme: 'light' } });
    expect(client.get().theme).toBe('light');
  });
});
