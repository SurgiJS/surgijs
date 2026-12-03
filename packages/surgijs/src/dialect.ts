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

/** `aria-*` and `data-*` attributes keep a boolean as the text `"true"` or `"false"`, as React writes it. */
export function str(value: unknown): unknown {
  return value === true || value === false ? '' + value : value;
}

const isText = (k: string): boolean => k.startsWith('aria-') || k.startsWith('data-');

const lastSeen = /* @__PURE__ */ new WeakMap<object, unknown>();
const verdicts = /* @__PURE__ */ new WeakMap<Event, boolean>();

/** Whether `e` changed the value of its form control: the one decision React makes once per event, however many `onChange` handlers sit above. */
function changes(e: Event): boolean {
  let yes = verdicts.get(e);
  if (yes === undefined) {
    const t = e.target as HTMLInputElement;
    const { tagName, type } = t;
    const checkable = tagName === 'INPUT' && (type === 'checkbox' || type === 'radio');
    const own = checkable ? 'click' : tagName === 'INPUT' ? (type === 'file' ? 'change' : 'input') : tagName === 'TEXTAREA' ? 'input' : tagName === 'SELECT' ? 'change' : '';
    yes = e.bubbles && e.type === own;
    if (yes && own !== 'change') {
      const now = checkable ? t.checked : t.value;
      yes = now !== (lastSeen.has(t) ? lastSeen.get(t) : checkable ? t.defaultChecked : t.defaultValue);
      lastSeen.set(t, now);
    }
    verdicts.set(e, yes);
  }
  return yes;
}

/**
 * React's `onChange` as listeners: it fires for the form controls below the element when their value
 * changes, on `input` for text, `click` for a checkbox or radio, `change` otherwise, when the event bubbles.
 * The listeners capture, so a descendant that stops propagation still reports its change.
 */
export function change(handler: ((e: Event) => void) | null | undefined): Record<string, unknown> {
  if (!handler) return {};
  const listener = Object.assign((e: Event) => changes(e) && handler(e), { capture: true });
  return { 'on:change': listener, 'on:input': listener, 'on:click': listener };
}

/** A bag as the props `spread` takes onto an element: handlers are called through the getter. */
export function unbag(bag: PropsBag): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k in bag) out[k] = isHandler(k) ? (...args: unknown[]) => bag[k]()?.(...args) : isText(k) ? () => str(bag[k]()) : bag[k];
  if (out.onChange) Object.assign(out, change(out.onChange as (e: Event) => void), { onChange: undefined });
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

/** `typeof value === 'function'` for a value that may be an element, which is a function here and an object in React. */
export const isFn = (value: unknown): boolean => typeof value === 'function' && !(value as Element).$$el;

export const isElement = (value: unknown): value is Element => typeof value === 'function' && (value as Element).$$el === true;

/** `event.isPropagationStopped()`, `event.isDefaultPrevented()` and `event.persist()` of a React synthetic event, on the native event. */
export const stopped = (e: Event): boolean => e.cancelBubble;
export const prevented = (e: Event): boolean => e.defaultPrevented;
export const persist = (): void => {};

/** What a hook is called with: a getter, and for an object or array literal also its parts as getters. */
type Arg = Accessor<any> & { b?: PropsBag | Accessor<any>[] };

/** A hook argument or result written as `{ a, b }` or `[a, b]`: a getter of the value that also exposes the getters of its parts. */
export function bag(parts: PropsBag): Arg {
  const get: Arg = () => {
    const out: PropsBag = {};
    for (const k in parts) out[k] = parts[k]();
    return out;
  };
  get.b = parts;
  return get;
}

export function tup(parts: Accessor<unknown>[]): Arg {
  const get: Arg = () => parts.map((p) => p());
  get.b = parts;
  return get;
}

/** The `[state, setState]` pair of `useState` or `useReducer` as a hook result. */
export function pair(p: [Accessor<unknown>, unknown]): Arg {
  return tup([p[0], () => p[1]]);
}

/** A getter that always returns `undefined`: the value of a hook parameter that was not passed. */
export const none = (): undefined => undefined;

/**
 * Getter of `key` in the value behind `arg`, or of the whole value when `key` is omitted;
 * `dflt()` replaces `undefined`. An argument written as a literal hands over the getter of the part itself.
 */
export function field(arg: Arg, key?: string | number, dflt?: () => unknown): Accessor<any> {
  let get: Accessor<any>;
  if (key === undefined) get = arg;
  else if (arg.b) get = (arg.b as PropsBag)[key] ?? none;
  else get = createMemo(() => (arg() as PropsBag | null | undefined)?.[key]);
  if (!dflt) return get;
  return () => {
    const v = get();
    return v === undefined ? dflt() : v;
  };
}

/** The parts of an object argument except `omit`, as a bag of getters. */
export function restArg(arg: Arg, omit: readonly string[]): PropsBag {
  return rest((arg.b as PropsBag | undefined) ?? lazy(arg), omit);
}

/** The values of the arguments a hook received through `...args`. */
export function list(args: Accessor<unknown>[]): unknown[] {
  return args.map((a) => a());
}

/** A bag as a plain object of the values it holds now. */
export function values(props: PropsBag): PropsBag {
  const out: PropsBag = {};
  for (const k in props) out[k] = k === 'ref' ? props[k] : props[k]();
  return out;
}

/** The object a memo holds, as an object whose fields read the memo's current value. */
export function live(get: Accessor<any>): unknown {
  const v = get();
  if (!v || typeof v !== 'object') return v;
  return new Proxy({} as Record<string | symbol, unknown>, {
    get: (_, k) => (k === '$$live' ? get : get()[k]),
    has: (_, k) => k in get(),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_, k) => (k in get() ? { value: get()[k], enumerable: true, configurable: true, writable: true } : undefined),
  });
}

/** The getter behind the first argument of a render prop: the live object's memo, or a constant getter of a plain value. */
export function renderArg(a: any): Arg {
  if (a && typeof a === 'object' && a.$$live) return a.$$live;
  return a === none ? none : () => a;
}

export { createMemo as memo };
