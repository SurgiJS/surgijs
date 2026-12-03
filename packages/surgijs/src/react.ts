/**
 * The React API that components compiled with `dialect: 'react'` call. The compiler points
 * `import ... from 'react'` here. Components run once, so a hook creates its signal, memo or
 * effect once, and the closures that `useCallback` receives read current values when they run.
 */
import { createSignal, type Signal } from './reactivity';
import { createRef, forwardRef } from './dialect';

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
