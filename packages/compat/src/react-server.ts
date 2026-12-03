/** `react` under the `react-server` condition: the subset React exposes to Server Components. */
export { Children, cloneElement, createElement, createRef, forwardRef, Fragment, isValidElement, lazy, memo } from './element.ts';
export { use, useCallback, useDebugValue, useId, useMemo } from './hooks.ts';
export { Activity, cache, captureOwnerStack, Profiler, StrictMode, Suspense, version } from './index.ts';

export const cacheSignal = (): AbortSignal | null => null;
