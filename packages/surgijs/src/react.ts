/**
 * The React API that components compiled with `dialect: 'react'` call. The compiler points
 * `import ... from 'react'` here. Components run once, so a hook creates its signal, memo or
 * effect once, and the closures that `useCallback` receives read current values when they run.
 */
import { createSignal, type Signal } from './reactivity';
import { createRef, el, forwardRef, isElement, thunks, type Element, type PropsBag } from './dialect';

export { createContext, useContext } from './context';
export { useEffect, useEffect as useInsertionEffect, useEffect as useLayoutEffect, useId, useMemo, useReducer } from './hooks';
export { createRef, forwardRef };

/** A function as the initial state is called once, as in React. */
export function useState<T>(init?: T | (() => T)): Signal<T> {
  return createSignal(typeof init === 'function' ? (init as () => T)() : (init as T));
}

/** A stable object that holds `init`. */
export function useRef<T>(init?: T): { current: T } {
  return { current: init as T };
}

/** The callback itself: it is created once and reads current values when called. */
export const useCallback = <T>(fn: T): T => fn;

/** A component that React would skip re-rendering for equal props is a plain component here. */
export const memo = <T>(component: T): T => component;
export const startTransition = (fn: () => void): void => fn();

/** A component that renders its children as they are. */
export const Fragment = (props: PropsBag): unknown => props.children;

export const isValidElement = isElement;

/** The element with `props` over its own; `children` replace the element's. */
export function cloneElement(element: Element, props?: Record<string, unknown> | null, ...children: unknown[]): Element {
  const next: PropsBag = { ...element.props, ...thunks(props) };
  if (children.length) next.children = () => (children.length === 1 ? children[0] : children);
  return el(element.type, next);
}

const flat = (children: unknown, out: unknown[] = []): unknown[] => {
  const value = typeof children === 'function' && !isElement(children) ? (children as () => unknown)() : children;
  if (Array.isArray(value)) for (const c of value) flat(c, out);
  else if (value != null && typeof value !== 'boolean') out.push(value);
  return out;
};

export const Children = {
  toArray: (children: unknown): unknown[] => flat(children),
  count: (children: unknown): number => flat(children).length,
  forEach: (children: unknown, fn: (child: unknown, index: number) => void): void => flat(children).forEach(fn),
  map: <T>(children: unknown, fn: (child: unknown, index: number) => T): T[] => flat(children).map(fn),
  only(children: unknown): unknown {
    const list = flat(children);
    if (list.length !== 1 || !isElement(list[0])) throw new Error('React.Children.only expected to receive a single React element child.');
    return list[0];
  },
};
