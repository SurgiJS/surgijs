/** The React DOM API that components compiled with `dialect: 'react'` call. */
import { createComponent } from './dom';
import { Portal } from './flow';
import { flush } from './reactivity';

/** `children` rendered into `container`, removed when the owner of the call is disposed. */
export const createPortal = (children: unknown, container: Element): unknown => createComponent(Portal, { mount: container, children } as never);

/** Runs `fn`, then the effects it scheduled. */
export function flushSync<T>(fn?: () => T): T | undefined {
  const result = fn?.();
  flush();
  return result;
}
