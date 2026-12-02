import { cleanup, createMemo, createSignal, getOwner, onCleanup, runOwned, untrack, type Accessor, type OwnerNode, type Setter } from './reactivity';
import type { JSX } from './jsx-runtime';
import { warn } from './warn';

export interface ForProps<T> {
  each: readonly T[] | null | undefined | Accessor<readonly T[] | null | undefined>;
  /**
   * Row key. Defaults to the item itself; keys must be unique. A key renders its row once:
   * the row does not re-render when the item's content changes. Read changing values through
   * signals in the row, or put them in the key (`${id}:${value}`) to get a new row.
   */
  by?: (item: T, index: number) => unknown;
  children: (item: T, index: Accessor<number>) => JSX.Element;
}

/** A row is its own owner: `v` the rendered view, `i` the index setter. */
interface Row extends OwnerNode {
  v: JSX.Element;
  i: Setter<number> | undefined;
}

/** Whether the warning about keying by identity was printed: it describes a pattern, so it prints once per page. */
let warnedIdentity = false;

/**
 * Keyed list. Each key renders once; rows move with few DOM operations and dispose
 * when their key leaves the list. `index` is a getter.
 */
export function For<T>(props: ForProps<T>): JSX.Element {
  const render = props.children;
  const by = props.by;
  const indexed = render.length > 1;
  let keys: unknown[] = [];
  let rows: Row[] = [];

  onCleanup(() => {
    rows.forEach(cleanup);
    keys = rows = [];
  });

  const fill = (row: Row, item: T, index: number): void => {
    let get: Accessor<number> = () => index;
    if (indexed) [get, row.i] = createSignal(index);
    row.v = render(item, get);
  };

  const make = (item: T, index: number, owner: OwnerNode | null): Row => {
    const row: Row = { c: null, b: null, p: owner, k: owner ? owner.k : null, v: undefined, i: undefined };
    runOwned(row, fill, item, index);
    return row;
  };

  /**
   * Keys at the end (shifted or not) and keys that kept their index take their rows without
   * lookups; only the remaining keys go through a map. Rows left unmatched dispose. When a row
   * render throws, the rows made in this pass dispose and the previous list stays.
   */
  const reconcile = (items: readonly T[], next: unknown[], owner: OwnerNode | null): Row[] => {
    const prev = keys;
    const old = rows;
    const out: Row[] = new Array(next.length);
    const made: Row[] = [];
    let end = old.length;
    let last = next.length;
    let moved: Map<unknown, Row> | undefined;
    try {
      while (end && last && prev[end - 1] === next[last - 1]) {
        const row = (out[--last] = old[--end]!);
        if (row.i && end !== last) row.i(last);
      }
      for (let i = 0; i < end; i++) {
        if (i < last && prev[i] === next[i]) out[i] = old[i]!;
        else if (last) {
          const dupe = (moved ||= new Map()).get(prev[i]);
          if (dupe) cleanup(dupe);
          moved.set(prev[i], old[i]!);
        } else cleanup(old[i]!);
      }
      for (let i = 0; i < last; i++) {
        if (out[i]) continue;
        const row = moved && moved.get(next[i]);
        if (row) {
          moved!.delete(next[i]);
          if (row.i) row.i(i);
          out[i] = row;
        } else made.push((out[i] = make(items[i]!, i, owner)));
      }
    } catch (err) {
      made.forEach(cleanup);
      throw err;
    }
    moved?.forEach(cleanup);
    return out;
  };

  return createMemo(() => {
    const each = props.each;
    const items = (typeof each === 'function' ? each() : each) || [];
    const owner = getOwner();
    if (process.env.NODE_ENV !== 'production' && !by && !warnedIdentity) {
      const first = items[0];
      if (first && (typeof first === 'object' || typeof first === 'function')) {
        warnedIdentity = true;
        warn(
          '<For> keys rows by object identity, so replacing an item with a copy re-creates its row and loses its state. ' +
            'Pass `by`, for example by={(item) => item.id}, or by={(item) => item} when identity is intended.',
        );
      }
    }
    const next = by ? items.map(by) : items.slice();
    const out = untrack(() => reconcile(items, next, owner));
    keys = next;
    rows = out;
    return out.map((row) => row.v);
  }) as unknown as JSX.Element;
}
