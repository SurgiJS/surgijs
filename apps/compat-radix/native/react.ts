// `react` for Radix sources compiled with `dialect: 'react'` onto @surgijs/core. Components run once and
// read props through getters, so this module holds only what such code calls at run time.
import { createRef, forwardRef } from '@surgijs/core/internal';

const notYet = (name: string) => (): never => {
  throw new Error(`React.${name} is not implemented for the native dialect yet.`);
};

export { createRef, forwardRef };
export const Children = { forEach: notYet('Children.forEach'), count: notYet('Children.count') };
export const isValidElement = (): boolean => false;
export const cloneElement = notYet('cloneElement');

/** Callbacks are created once per component, so they are already stable. */
export const useCallback = <T>(fn: T): T => fn;

export default { createRef, forwardRef, Children, isValidElement, cloneElement, useCallback };
