import { afterEach, describe, expect, it } from 'vitest';
import { act, createContext, lazy, Suspense, use, useContext, useEffect, useState } from '../src/index.ts';
import { cleanup, render, tick } from './helpers.ts';

afterEach(cleanup);

describe('Suspense', () => {
  it('shows the fallback, then a lazy component once it loads', async () => {
    const Lazy = lazy(() => Promise.resolve({ default: (p: { label: string }) => <button>{p.label}</button> }));
    const { container } = render(
      <Suspense fallback={<i>loading</i>}>
        <Lazy label="go" />
      </Suspense>,
    );
    expect(container.innerHTML).toBe('<i>loading</i>');
    await act(async () => {
      await tick();
    });
    expect(container.innerHTML).toBe('<button>go</button>');
  });

  it('unwraps a thenable with use()', async () => {
    let resolve!: (v: string) => void;
    const p = new Promise<string>((r) => (resolve = r));
    const Read = () => <b>{use(p)}</b>;
    const { container } = render(
      <Suspense fallback={<i>loading</i>}>
        <Read />
      </Suspense>,
    );
    expect(container.innerHTML).toBe('<i>loading</i>');
    await act(async () => {
      resolve('done');
      await tick();
    });
    expect(container.innerHTML).toBe('<b>done</b>');
  });
});

describe('Suspense siblings', () => {
  it('renders and runs effects for siblings of a suspended boundary', async () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    const Ctx = createContext<(label: string) => void>(() => {});
    let seen: string[] = [];
    function Provider({ children }: { children: unknown }) {
      const [items, setItems] = useState<string[]>([]);
      seen = items;
      return <Ctx.Provider value={(label) => setItems((x) => [...x, label])}>{children}</Ctx.Provider>;
    }
    function Item({ label }: { label: string }) {
      const add = useContext(Ctx);
      useEffect(() => add(label), []);
      return <div>{label}</div>;
    }
    function Deferred({ children }: { children: any }) {
      use(promise);
      return children;
    }
    let container!: HTMLElement;
    await act(async () => {
      container = render(
        <Provider>
          <Item label="a" />
          <Suspense fallback={<span>loading</span>}>
            <Deferred>
              <Item label="b" />
            </Deferred>
          </Suspense>
          <Item label="c" />
        </Provider>,
      ).container;
    });
    expect(container.textContent).toBe('aloadingc');
    expect(seen).toEqual(['a', 'c']);
    await act(async () => {
      resolve();
      await promise;
    });
    expect(container.textContent).toBe('abc');
    expect(seen).toEqual(['a', 'c', 'b']);
  });
});
