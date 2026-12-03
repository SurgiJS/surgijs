/** `react/jsx-runtime` and `react/jsx-dev-runtime`. */
import { jsx, staticElement } from './element.ts';

export { Fragment } from './element.ts';
export { jsx, staticElement };
export const jsxs = jsx;
export const jsxDEV = (type: unknown, config: any, key?: unknown): ReturnType<typeof jsx> => jsx(type, config, key);

/**
 * Loose JSX types for code type-checked against this runtime directly. Applications built with the
 * React toolchain keep `@types/react`, which describes the same elements.
 */
export namespace JSX {
  export type Element = ReturnType<typeof jsx>;
  export interface ElementChildrenAttribute {
    children: {};
  }
  export interface IntrinsicAttributes {
    key?: string | number | bigint | null | undefined;
  }
  export interface IntrinsicElements {
    [tag: string]: any;
  }
}
