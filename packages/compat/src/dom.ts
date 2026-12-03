/** `react-dom`: portals, `flushSync` and resource hints. */
import { PORTAL, type ReactElement } from './shared.ts';
import { batchedUpdates, flushSync } from './reconciler.ts';

export const version = '19.3.0';

export function createPortal(children: unknown, container: Element | DocumentFragment, key?: string | null): ReactElement {
  if (!container || (container.nodeType !== 1 && container.nodeType !== 9 && container.nodeType !== 11)) throw new Error('Target container is not a DOM element.');
  const portal = { $$typeof: PORTAL, key: key == null ? null : '' + key, children, containerInfo: container, implementation: null };
  return portal as unknown as ReactElement;
}

export function unstable_batchedUpdates<A, R>(fn: (a: A) => R, a: A): R {
  return batchedUpdates(fn, a);
}

const noop = (): void => {};
export const preconnect = noop;
export const prefetchDNS = noop;
export const preinit = noop;
export const preinitModule = noop;
export const preload = noop;
export const preloadModule = noop;
export const requestFormReset = noop;

export function useFormStatus(): { pending: boolean; data: null; method: null; action: null } {
  return { pending: false, data: null, method: null, action: null };
}

import { useActionState } from './hooks.ts';

export const useFormState = useActionState;
export { flushSync };

export const __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE = { d: {}, p: 0, findDOMNode: null };


const ReactDOM = {
  createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule, requestFormReset,
  unstable_batchedUpdates, useFormState, useFormStatus, version, __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,
};
export default ReactDOM;
