/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it, vi } from 'vitest';
import { createElement, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { createStore, remote, type Store } from '@surgijs/store';
import { StoreProvider, useStatus, useStore } from '@surgijs/store/react';

function mount(ui: ReactNode) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => {
    root.render(ui);
  });
  return {
    el,
    unmount: () => {
      act(() => root.unmount());
      el.remove();
    },
  };
}

describe('useStore snapshot', () => {
  it('does not abort remotes on unrelated parent re-renders', async () => {
    let loads = 0;
    const store = createStore({
      noise: 0,
      users: remote({
        deps: () => '/users',
        fetch: async () => {
          loads++;
          await new Promise((r) => setTimeout(r, 30));
          return loads;
        },
        retry: false,
        staleTime: Infinity,
        gcTime: 0,
      }),
    });

    function Child() {
      const { users } = useStore(store);
      return createElement('span', { 'data-users': String(users) });
    }

    function Parent() {
      const [n, setN] = useState(0);
      return createElement(
        'div',
        null,
        createElement('button', { onClick: () => setN((x) => x + 1) }, String(n)),
        createElement(Child),
      );
    }

    const { el, unmount } = mount(
      createElement(StoreProvider, { store: store as never }, createElement(Parent)),
    );
    await vi.waitFor(() => expect(el.querySelector('[data-users]')?.getAttribute('data-users')).toBe('1'));
    expect(loads).toBe(1);

    await act(async () => {
      el.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      el.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(loads).toBe(1);
    expect(el.querySelector('[data-users]')?.getAttribute('data-users')).toBe('1');
    unmount();
  });
});

describe('useStatus', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  }

  function makeStore(gate: Promise<unknown> = Promise.resolve(), options: { staleTime?: number } = {}) {
    return createStore({
      id: 1,
      city: remote({
        deps: (get) => [get.id],
        fetch: async (get) => {
          await gate;
          return { name: `city-${get('id')}` };
        },
        retry: false,
        gcTime: 0,
        ...options,
      }),
    });
  }

  const statusOf = (el: HTMLElement) => el.querySelector('span')?.getAttribute('data-status');

  it('follows the remote status and keeps it loaded while mounted', async () => {
    const gate = deferred<void>();
    const store = makeStore(gate.promise);
    function View() {
      const status = useStatus(store, 'city');
      return createElement('span', { 'data-status': status.status });
    }
    const { el, unmount } = mount(createElement(View));
    expect(statusOf(el)).toBe('pending');
    await act(async () => {
      gate.resolve();
    });
    await vi.waitFor(() => expect(statusOf(el)).toBe('success'));
    expect(store.status('city').isActive).toBe(true);
    unmount();
    expect(store.status('city').isActive).toBe(false);
  });

  it('reads the store from StoreProvider when called with a key', async () => {
    const store = makeStore();
    type StoreDef = typeof store extends Store<infer D> ? D : never;
    function View() {
      const status = useStatus<StoreDef, 'city'>('city');
      return createElement('span', { 'data-status': status.status });
    }
    const { el, unmount } = mount(createElement(StoreProvider, { store: store as never }, createElement(View)));
    await vi.waitFor(() => expect(statusOf(el)).toBe('success'));
    unmount();
  });

  it('accepts a key without type arguments inside StoreProvider', () => {
    const store = makeStore();
    function View() {
      const status = useStatus('city');
      return createElement('span', { 'data-status': status.status });
    }
    const { el, unmount } = mount(createElement(StoreProvider, { store: store as never }, createElement(View)));
    expect(statusOf(el)).toBe('pending');
    unmount();
  });

  it('reports isActive for a remote prefetched before mount', async () => {
    const store = makeStore(Promise.resolve(), { staleTime: Infinity });
    await store.prefetch('city');
    expect(store.status('city').isActive).toBe(false);
    function View() {
      const status = useStatus(store, 'city');
      return createElement('span', { 'data-status': String(status.isActive) });
    }
    const { el, unmount } = mount(createElement(View));
    expect(statusOf(el)).toBe('true');
    unmount();
  });
});
