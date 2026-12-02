import { describe, expect, it, vi } from 'vitest';
import {
  batch,
  createEffect,
  createMemo,
  createRenderEffect,
  createRoot,
  createSelector,
  createSignal,
  deferMount,
  flush,
  onCleanup,
  untrack,
  useEffect,
  useMemo,
} from '@surgijs/core';
import { bind } from '@surgijs/core/internal';

describe('signals', () => {
  it('reads and writes with Object.is', () => {
    const [n, setN] = createSignal(1);
    expect(n()).toBe(1);
    expect(setN(2)).toBe(2);
    expect(n()).toBe(2);
    setN((v) => v + 1);
    expect(n()).toBe(3);
  });

  it('batches writes into one microtask', async () => {
    const [n, setN] = createSignal(0);
    const seen: number[] = [];
    createRoot(() => createRenderEffect(() => seen.push(n())));
    setN(1);
    setN(2);
    expect(seen).toEqual([0]);
    await Promise.resolve();
    expect(seen).toEqual([0, 2]);
  });

  it('skips equal writes', () => {
    const [n, setN] = createSignal(NaN);
    let runs = 0;
    createRoot(() => createRenderEffect(() => (n(), runs++)));
    setN(NaN);
    flush();
    expect(runs).toBe(1);
  });
});

describe('computations', () => {
  it('drops dependencies that a rerun no longer reads', () => {
    const [cond, setCond] = createSignal(true);
    const [a, setA] = createSignal('a');
    const [b, setB] = createSignal('b');
    const seen: string[] = [];
    createRoot(() => createRenderEffect(() => seen.push(cond() ? a() : b())));
    setCond(false);
    flush();
    setA('A');
    flush();
    expect(seen).toEqual(['a', 'b']);
    setB('B');
    flush();
    expect(seen).toEqual(['a', 'b', 'B']);
  });

  it('memos recompute once and notify only on change', () => {
    const [n, setN] = createSignal(1);
    let calls = 0;
    const parity = createMemo(() => (calls++, n() % 2));
    const seen: number[] = [];
    createRoot(() => createRenderEffect(() => seen.push(parity())));
    setN(3);
    flush();
    expect(calls).toBe(2);
    expect(seen).toEqual([1]);
    setN(4);
    flush();
    expect(seen).toEqual([1, 0]);
  });

  it('reads fresh memo values synchronously after a write', () => {
    const [n, setN] = createSignal(1);
    const double = createMemo(() => n() * 2);
    setN(5);
    expect(double()).toBe(10);
  });

  it('runs effects without glitches across memos', () => {
    const [n, setN] = createSignal(1);
    const double = createMemo(() => n() * 2);
    const seen: string[] = [];
    createRoot(() => createEffect(() => seen.push(`${n()}:${double()}`)));
    flush();
    setN(2);
    flush();
    expect(seen).toEqual(['1:2', '2:4']);
  });

  it('passes the previous value to render effects', () => {
    const [n, setN] = createSignal(1);
    const prev: (number | undefined)[] = [];
    createRoot(() =>
      createRenderEffect((p: number | undefined) => {
        prev.push(p);
        return n();
      }),
    );
    setN(2);
    flush();
    expect(prev).toEqual([undefined, 1]);
  });

  it('disposes owned computations and cleanups', () => {
    const [n, setN] = createSignal(0);
    const log: string[] = [];
    const dispose = createRoot((d) => {
      createRenderEffect(() => {
        n();
        onCleanup(() => log.push('cleanup'));
      });
      return d;
    });
    setN(1);
    flush();
    expect(log).toEqual(['cleanup']);
    dispose();
    expect(log).toEqual(['cleanup', 'cleanup']);
    setN(2);
    flush();
    expect(log).toEqual(['cleanup', 'cleanup']);
  });

  it('runs cleanups untracked, so a computation that disposes does not subscribe to their reads', () => {
    const [read, setRead] = createSignal(0);
    let runs = 0;
    createRoot(() =>
      createRenderEffect(() => {
        runs++;
        createRoot((d) => {
          onCleanup(() => read());
          return d;
        })();
      }),
    );
    setRead(1);
    flush();
    expect(runs).toBe(1);
  });

  it('untrack and batch', () => {
    const [a, setA] = createSignal(1);
    const [b, setB] = createSignal(1);
    let runs = 0;
    createRoot(() => createRenderEffect(() => (a(), untrack(b), runs++)));
    setB(2);
    flush();
    expect(runs).toBe(1);
    batch(() => {
      setA(2);
      setA(3);
    });
    expect(runs).toBe(2);
  });

  it('deferMount runs effects after the body', () => {
    const log: string[] = [];
    createRoot(() =>
      deferMount(() => {
        createEffect(() => log.push('effect'));
        log.push('body');
      }),
    );
    expect(log).toEqual(['body', 'effect']);
  });

  it('drops the sources of a computation that disposes its own root while running', () => {
    const [done, setDone] = createSignal(true);
    let runs = 0;
    createRoot((dispose) =>
      createRenderEffect(() => {
        runs++;
        if (done()) dispose();
      }),
    );
    expect(runs).toBe(1);
    setDone(false);
    flush();
    expect(runs).toBe(1);
    setDone(true);
    flush();
    expect(runs).toBe(1);
  });

  it('deferMount runs every effect before rethrowing the first error', () => {
    const log: string[] = [];
    expect(() =>
      createRoot(() =>
        deferMount(() => {
          createEffect(() => log.push('first'));
          createEffect(() => {
            throw new Error('boom');
          });
          createEffect(() => log.push('third'));
        }),
      ),
    ).toThrow('boom');
    expect(log).toEqual(['first', 'third']);
  });

  it('useEffect tracks deps only and runs cleanup', () => {
    const [a, setA] = createSignal(0);
    const [b, setB] = createSignal(0);
    const log: string[] = [];
    createRoot(() =>
      useEffect(
        () => {
          log.push(`run ${a()} ${b()}`);
          return () => log.push('cleanup');
        },
        () => a(),
      ),
    );
    flush();
    setB(1);
    flush();
    setA(1);
    flush();
    expect(log).toEqual(['run 0 0', 'cleanup', 'run 1 1']);
  });

  it('useEffect takes an array of getters and runs [] once', () => {
    const [a, setA] = createSignal(0);
    const [b, setB] = createSignal(0);
    const log: string[] = [];
    createRoot(() => {
      useEffect(() => void log.push(`deps ${a()} ${b()}`), [a]);
      useEffect(() => void log.push(`once ${a()}`), []);
    });
    flush();
    setB(1);
    flush();
    setA(1);
    flush();
    expect(log).toEqual(['deps 0 0', 'once 0', 'deps 1 1']);
  });

  it('useMemo recomputes only when its deps change', () => {
    const [a, setA] = createSignal(1);
    const [b, setB] = createSignal(10);
    let runs = 0;
    let sum!: () => number;
    let tracked!: () => number;
    createRoot(() => {
      sum = useMemo(() => (runs++, a() + b()), [a]);
      tracked = useMemo(() => a() + b());
    });
    expect([sum(), tracked(), runs]).toEqual([11, 11, 1]);
    setB(20);
    flush();
    expect([sum(), tracked(), runs]).toEqual([11, 21, 1]);
    setA(2);
    flush();
    expect([sum(), tracked(), runs]).toEqual([22, 22, 2]);
  });
});

describe('flush', () => {
  it('stops an effect that keeps writing the signal it reads', () => {
    const [n, setN] = createSignal(0);
    let runs = 0;
    createRoot(() =>
      createEffect(() => {
        runs++;
        setN(n() + 1);
      }),
    );
    flush();
    setN(-1);
    expect(() => flush()).toThrow(/Infinite update loop/);
    expect(runs).toBeGreaterThan(1000);
    const after = runs;
    flush();
    expect(runs).toBe(after);
  });
});

describe('bind', () => {
  it('keeps the remaining observers when one binding disposes', () => {
    const [n, setN] = createSignal(1);
    const a = { v: 0 };
    const b = { v: 0 };
    const c = { v: 0 };
    const disposeA = createRoot((d) => {
      bind(a, n, (el, v: number) => (el.v = v));
      return d;
    });
    const disposeB = createRoot((d) => {
      bind(b, n, (el, v: number) => (el.v = v));
      return d;
    });
    createRoot(() => bind(c, n, (el, v: number) => (el.v = v)));
    disposeA();
    setN(2);
    flush();
    expect([a.v, b.v, c.v]).toEqual([1, 2, 2]);
    disposeB();
    setN(3);
    flush();
    expect([a.v, b.v, c.v]).toEqual([1, 2, 3]);
  });

  it('disposes every binding of an owner', () => {
    const [n, setN] = createSignal(1);
    const nodes = [{ v: 0 }, { v: 0 }, { v: 0 }];
    const dispose = createRoot((d) => {
      for (const node of nodes) bind(node, n, (el, v: number) => (el.v = v));
      return d;
    });
    dispose();
    setN(2);
    flush();
    expect(nodes.map((x) => x.v)).toEqual([1, 1, 1]);
  });

  it('applies on change through a direct read', () => {
    const [n, setN] = createSignal(1);
    const node = { v: 0 };
    let applied = 0;
    const dispose = createRoot((d) => {
      bind(node, n, (el, v) => ((el.v = v), applied++));
      return d;
    });
    expect(node.v).toBe(1);
    setN(2);
    flush();
    expect(node.v).toBe(2);
    dispose();
    setN(3);
    flush();
    expect(node.v).toBe(2);
    expect(applied).toBe(2);
  });

  it('passes a getter to a hoisted reader', () => {
    const [a, setA] = createSignal(1);
    const node = { v: 0 };
    const read = (p0: () => number) => p0() * 2;
    createRoot(() => bind(node, read, (el, v: number) => (el.v = v), a));
    expect(node.v).toBe(2);
    setA(10);
    flush();
    expect(node.v).toBe(20);
  });

  it('collects several sources in one binding', () => {
    const [a, setA] = createSignal(1);
    const [b, setB] = createSignal(2);
    const node = { v: 0 };
    createRoot(() => bind(node, () => a() + b() + a(), (el, v: number) => (el.v = v)));
    expect(node.v).toBe(4);
    setA(10);
    setB(20);
    flush();
    expect(node.v).toBe(40);
  });

  it('reads memos as sources', () => {
    const [n, setN] = createSignal(1);
    const double = createMemo(() => n() * 2);
    const node = { v: 0 };
    createRoot(() => bind(node, double, (el, v: number) => (el.v = v)));
    setN(4);
    flush();
    expect(node.v).toBe(8);
  });

  it('disposes many bindings of one source with at most one search of its observer list', () => {
    const [sel, setSel] = createSignal(0);
    const [label] = createSignal('x');
    const disposers: (() => void)[] = [];
    for (let i = 0; i < 500; i++)
      createRoot((d) => {
        disposers.push(d);
        bind({}, () => (sel() === i ? label() : ''), () => {});
      });
    const search = vi.spyOn(Array.prototype, 'lastIndexOf');
    try {
      for (const d of disposers) d();
      expect(search.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      search.mockRestore();
    }
    setSel(1);
    flush();
  });

  it('keeps exactly the surviving bindings after disposal in any order', () => {
    const [n, setN] = createSignal(0);
    const nodes = Array.from({ length: 200 }, () => ({ v: 0 }));
    const disposers = nodes.map((node) => createRoot((d) => (bind(node, n, (el, v: number) => (el.v = v)), d)));
    const gone = new Set<number>();
    for (let k = 0; k < 120; k++) {
      const i = (k * 37 + 11) % nodes.length;
      if (!gone.has(i)) disposers[i]!(), gone.add(i);
    }
    setN(7);
    flush();
    nodes.forEach((node, i) => expect(node.v).toBe(gone.has(i) ? 0 : 7));
  });

  it('follows sources that a conditional read switches to', () => {
    const [cond, setCond] = createSignal(true);
    const [a, setA] = createSignal('a1');
    const [b, setB] = createSignal('b1');
    const node = { v: '' };
    createRoot(() => bind(node, () => (cond() ? a() : b()), (el, v: string) => (el.v = v)));
    setCond(false);
    flush();
    expect(node.v).toBe('b1');
    setB('b2');
    flush();
    expect(node.v).toBe('b2');
    setA('a2');
    flush();
    expect(node.v).toBe('b2');
    setCond(true);
    flush();
    expect(node.v).toBe('a2');
  });
});

describe('createSelector', () => {
  it('re-runs only the readers of the previous and the next key', () => {
    const [selected, setSelected] = createSignal<number | undefined>(undefined);
    const is = createSelector(selected);
    const runs = [0, 0, 0, 0];
    const nodes = runs.map(() => ({ v: false }));
    createRoot(() =>
      nodes.forEach((node, i) =>
        bind(
          node,
          () => (runs[i]!++, is(i)),
          (el, v: boolean) => (el.v = v),
        ),
      ),
    );
    expect(runs).toEqual([1, 1, 1, 1]);
    setSelected(1);
    flush();
    expect(nodes.map((n) => n.v)).toEqual([false, true, false, false]);
    expect(runs).toEqual([1, 2, 1, 1]);
    setSelected(3);
    flush();
    expect(nodes.map((n) => n.v)).toEqual([false, false, false, true]);
    expect(runs).toEqual([1, 3, 1, 2]);
  });

  it('notifies effects and reads the current value outside a computation', () => {
    const [selected, setSelected] = createSignal('a');
    const is = createSelector(selected);
    const seen: boolean[] = [];
    createRoot(() => createRenderEffect(() => seen.push(is('b'))));
    expect(is('a')).toBe(true);
    setSelected('b');
    expect(is('b')).toBe(true);
    flush();
    expect(seen).toEqual([false, true]);
  });

  it('keeps observed keys when it drops unobserved ones', async () => {
    const [selected, setSelected] = createSignal(-1);
    const is = createSelector(selected);
    const disposers: (() => void)[] = [];
    const nodes = Array.from({ length: 200 }, () => ({ v: false }));
    nodes.forEach((node, i) =>
      createRoot((dispose) => {
        disposers.push(dispose);
        bind(node, () => is(i), (el, v: boolean) => (el.v = v));
      }),
    );
    for (let i = 0; i < 150; i++) disposers[i]!();
    createRoot(() => bind({ v: false }, () => is(1000), () => {}));
    await Promise.resolve();
    setSelected(199);
    flush();
    expect(nodes[199]!.v).toBe(true);
    setSelected(5);
    flush();
    expect(nodes[199]!.v).toBe(false);
    expect(nodes[5]!.v).toBe(false);
  });
});
