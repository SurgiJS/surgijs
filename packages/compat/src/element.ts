import {
  CONSUMER,
  CONTEXT,
  ELEMENT,
  FORWARD_REF,
  FRAGMENT,
  hasOwn,
  isThenable,
  LAZY,
  LEGACY_ELEMENT,
  MEMO,
  PORTAL,
  STATIC,
  trackThenable,
  type ReactElement,
  type Thenable,
  type ExoticComponent,
} from './shared.ts';

/** Fills `undefined` props from `defaults`; copies `props` first unless it is already a fresh object. */
export function withDefaults(defaults: any, props: any, copied: boolean): any {
  if (!defaults) return props;
  let out = props;
  for (const k in defaults) {
    if (out[k] !== undefined) continue;
    if (!copied && out === props) out = { ...props };
    out[k] = defaults[k];
  }
  return out;
}

export function makeElement(type: any, key: string | null, props: any): ReactElement {
  return { $$typeof: ELEMENT, type, key, ref: props.ref !== undefined ? props.ref : null, props, _owner: null, _store: {} };
}

/** Automatic JSX runtime entry: `props` carries `children`; `key` comes separately. */
export function jsx(type: any, config: any, maybeKey?: unknown): ReactElement {
  let key: string | null = maybeKey !== undefined ? '' + maybeKey : null;
  let props = config;
  if (config.key !== undefined) key = '' + config.key;
  if ('key' in config) {
    props = {};
    for (const k in config) if (k !== 'key') props[k] = config[k];
  }
  return makeElement(type, key, props);
}

export function createElement(type: any, config?: any, ...children: any[]): ReactElement {
  const props: any = {};
  let key: string | null = null;
  if (config != null) {
    if (config.key !== undefined) key = '' + config.key;
    for (const k in config) if (hasOwn(config, k) && k !== 'key' && k !== '__self' && k !== '__source') props[k] = config[k];
  }
  if (children.length === 1) props.children = children[0];
  else if (children.length > 1) props.children = children;
  // React 19 still resolves `defaultProps` here for every type; `jsx()` leaves them to class components.
  return makeElement(type, key, type ? withDefaults(type.defaultProps, props, true) : props);
}

export function cloneElement(element: ReactElement, config?: any, ...children: any[]): ReactElement {
  if (element == null) throw new Error(`The argument must be a React element, but you passed ${element}.`);
  const props: any = { ...element.props };
  let key = element.key;
  if (config != null) {
    if (config.key !== undefined) key = '' + config.key;
    for (const k in config) {
      if (!hasOwn(config, k) || k === 'key' || k === '__self' || k === '__source') continue;
      if (k === 'ref' && config.ref === undefined) continue;
      props[k] = config[k];
    }
  }
  if (children.length === 1) props.children = children[0];
  else if (children.length > 1) props.children = children;
  return makeElement(element.type, key, props);
}

export const isValidElement = (o: unknown): o is ReactElement =>
  typeof o === 'object' && o !== null && ((o as any).$$typeof === ELEMENT || (o as any).$$typeof === LEGACY_ELEMENT);

export function forwardRef(render: (props: any, ref: any) => any): any {
  return { $$typeof: FORWARD_REF, render };
}

export function memo(type: any, compare?: (a: any, b: any) => boolean): any {
  return { $$typeof: MEMO, type, compare: compare ?? null };
}

interface LazyPayload {
  _status: -1 | 0 | 1 | 2;
  _result: any;
}

function lazyInit(payload: LazyPayload): any {
  if (payload._status === -1) {
    const thenable = payload._result();
    payload._status = 0;
    payload._result = thenable;
    thenable.then(
      (mod: any) => {
        if (payload._status === 0) {
          payload._status = 1;
          payload._result = mod;
        }
      },
      (err: unknown) => {
        if (payload._status === 0) {
          payload._status = 2;
          payload._result = err;
        }
      },
    );
  }
  if (payload._status === 1) return payload._result.default;
  throw payload._result;
}

export function lazy(ctor: () => PromiseLike<{ default: any }>): any {
  return { $$typeof: LAZY, _payload: { _status: -1, _result: ctor }, _init: lazyInit };
}

/** Resolves a lazy type or node; throws the pending thenable while it loads. */
export function resolveLazy(value: any): any {
  return value._init(value._payload);
}

export interface Context<T> extends ExoticComponent<{ value: T; children?: unknown }> {
  _currentValue: T;
  Provider: Context<T>;
  Consumer: ExoticComponent<{ children: (value: T) => unknown }> & { _context: Context<T> };
  displayName?: string;
}

export function createContext<T>(defaultValue: T): Context<T> {
  const context = { $$typeof: CONTEXT, _currentValue: defaultValue } as unknown as Context<T>;
  context.Provider = context;
  context.Consumer = { $$typeof: CONSUMER, _context: context } as unknown as Context<T>['Consumer'];
  return context;
}

export const createRef = <T>(): { current: T | null } => ({ current: null });

/** Element produced by the compiler for a static subtree: cloned from a template on mount. */
export function staticElement(html: string, ns = 0): ReactElement {
  return makeElement({ $$typeof: STATIC, html, ns, tmpl: null }, null, {});
}

/* ------------------------------------------------------------------ Children */

const escapeKey = (key: string): string => '$' + key.replace(/[=:]/g, (c) => (c === '=' ? '=0' : '=2'));
const escapeUserKey = (text: string): string => text.replace(/\/+/g, '$&/');

function childKey(child: any, index: number): string {
  if (typeof child === 'object' && child !== null && child.key != null) return escapeKey('' + child.key);
  return index.toString(36);
}

function mapInto(children: any, out: any[], escapedPrefix: string, nameSoFar: string, fn: (c: any) => any): number {
  let type = typeof children;
  if (type === 'undefined' || type === 'boolean') children = null;
  let invoke = false;
  if (children === null) invoke = true;
  else if (type === 'string' || type === 'number' || type === 'bigint') invoke = true;
  else if (type === 'object') {
    if (children.$$typeof === ELEMENT || children.$$typeof === LEGACY_ELEMENT || children.$$typeof === PORTAL) invoke = true;
    else if (children.$$typeof === LAZY) return mapInto(resolveLazy(children), out, escapedPrefix, nameSoFar, fn);
  }
  if (invoke) {
    const child = children;
    let mapped = fn(child);
    const name = nameSoFar === '' ? '.' + childKey(child, 0) : nameSoFar;
    if (Array.isArray(mapped)) {
      const prefix = name != null ? escapeUserKey(name) + '/' : '';
      mapInto(mapped, out, prefix, '', (c) => c);
    } else if (mapped != null) {
      if (isValidElement(mapped)) {
        const key =
          escapedPrefix +
          (mapped.key != null && (!child || child.key !== mapped.key) ? escapeUserKey('' + mapped.key) + '/' : '') +
          name;
        mapped = makeElement(mapped.type, key, mapped.props);
      }
      out.push(mapped);
    }
    return 1;
  }
  let count = 0;
  const next = nameSoFar === '' ? '.' : nameSoFar + ':';
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) count += mapInto(children[i], out, escapedPrefix, next + childKey(children[i], i), fn);
  } else if (children && typeof children[Symbol.iterator] === 'function') {
    let i = 0;
    for (const c of children) count += mapInto(c, out, escapedPrefix, next + childKey(c, i++), fn);
  } else if (type === 'object') {
    if (isThenable(children)) {
      const t = children as Thenable;
      trackThenable(t);
      if (t.status === 'fulfilled') return mapInto(t.value, out, escapedPrefix, nameSoFar, fn);
      throw t.status === 'rejected' ? t.reason : t;
    }
    const s = String(children);
    throw new Error(
      `Objects are not valid as a React child (found: ${s === '[object Object]' ? 'object with keys {' + Object.keys(children).join(', ') + '}' : s}). If you meant to render a collection of children, use an array instead.`,
    );
  }
  return count;
}

function mapChildren(children: any, fn: (c: any, i: number) => any, ctx?: unknown): any[] | null | undefined {
  if (children == null) return children;
  const out: any[] = [];
  let i = 0;
  mapInto(children, out, '', '', (c) => fn.call(ctx, c, i++));
  return out;
}

export const Children = {
  map: mapChildren,
  forEach(children: any, fn: (c: any, i: number) => void, ctx?: unknown): void {
    mapChildren(children, function (this: unknown, c, i) {
      fn.call(this, c, i);
    }, ctx);
  },
  count(children: any): number {
    let n = 0;
    mapChildren(children, () => {
      n++;
    });
    return n;
  },
  toArray(children: any): any[] {
    return mapChildren(children, (c) => c) ?? [];
  },
  only(children: any): any {
    if (!isValidElement(children)) throw new Error('React.Children.only expected to receive a single React element child.');
    return children;
  },
};

export { FRAGMENT as Fragment };
