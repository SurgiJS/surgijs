/**
 * Helpers for components compiled with `dialect: 'react'`: source written for React, where a
 * component destructures its props and renders `<Comp {...rest} ref={ref} />`. A component receives
 * a bag of getters, one per prop; `ref` is the one entry handed over as is.
 */
import { createComponent, spread } from './dom';
import { createMemo, untrack, type Accessor } from './reactivity';

export type PropsBag = Record<string, any>;

const isHandler = (k: string): boolean => k.length > 2 && k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110 && k.charCodeAt(2) < 91 && k.charCodeAt(2) > 64;

/** Getter for prop `key`, falling back to `fallback()` while the prop is absent or `undefined`. */
export function prop<T = unknown>(bag: PropsBag, key: string, fallback?: () => T): Accessor<T | undefined> {
  if (key === 'ref') return () => bag.ref;
  return () => {
    const get = bag[key];
    const v = get ? get() : undefined;
    return v === undefined && fallback ? fallback() : v;
  };
}

/** The props of `bag` except `omit`, still getters. */
export function rest(bag: PropsBag, omit: readonly string[]): PropsBag {
  const out: PropsBag = {};
  for (const k in bag) if (!omit.includes(k)) out[k] = bag[k];
  return out;
}

/** A plain object as a bag: each value becomes a getter. */
export function thunks(obj: Record<string, unknown> | null | undefined): PropsBag {
  const out: PropsBag = {};
  if (obj) for (const k in obj) out[k] = k === 'ref' ? obj[k] : () => obj[k];
  return out;
}

/** A getter of a plain object as a bag: the keys are read once, the values stay live. */
export function lazy(get: Accessor<Record<string, unknown> | null | undefined>): PropsBag {
  const out: PropsBag = {};
  const first = untrack(get);
  if (first) for (const k in first) out[k] = k === 'ref' ? first[k] : () => get()?.[k];
  return out;
}

/** A bag as the props `spread` takes onto an element: handlers are called through the getter. */
export function unbag(bag: PropsBag): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k in bag) out[k] = isHandler(k) ? (...args: unknown[]) => bag[k]()?.(...args) : bag[k];
  return out;
}

function createHost(tag: string, props: PropsBag): Node {
  const el = document.createElement(tag);
  spread(el, unbag(props));
  return el;
}

/**
 * A component whose type is chosen by `type()`: a tag name or a component function. When the
 * type changes, the previous instance is disposed and a new one renders.
 */
export function dyn(type: Accessor<unknown>): (props: PropsBag) => Accessor<unknown> {
  return (props) =>
    createMemo(() => {
      const t = type();
      return untrack(() =>
        typeof t === 'string' ? createHost(t, props) : typeof t === 'function' ? createComponent(t as (p: PropsBag) => unknown, props) : null,
      );
    });
}

export interface ForwardRef<P> {
  (props: P): unknown;
  displayName?: string;
}

/** A component that also receives the `ref` its parent passed as the second argument. */
export function forwardRef<P extends PropsBag, R>(render: (props: P, ref: R | null) => unknown): ForwardRef<P> {
  const component: ForwardRef<P> = (props) => render(props, (props.ref as R | undefined) ?? null);
  return component;
}

export function createRef<T = unknown>(): { current: T | null } {
  return { current: null };
}

/** A getter that returns `value`: what a prop becomes when the component assigns to it. */
export function box<T>(value: T): Accessor<T> {
  return () => value;
}

/**
 * An element that renders later, from the type and the props bag it was written with. It is a
 * function, so `insert` renders it like any thunk, and a component such as `Slot` can read
 * `type` and `props` and render it with more props through `el`.
 */
export interface Element {
  (): unknown;
  $$el: true;
  type: string | ((props: PropsBag) => unknown);
  props: PropsBag;
}

export function el(type: Element['type'], props: PropsBag): Element {
  const render = (() => (typeof type === 'string' ? createHost(type, props) : createComponent(type, props))) as Element;
  render.$$el = true;
  render.type = type;
  render.props = props;
  return render;
}

export const isElement = (value: unknown): value is Element => typeof value === 'function' && (value as Element).$$el === true;

export { createMemo as memo };
