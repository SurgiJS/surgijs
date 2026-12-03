/** `react-dom/server`: renders elements to HTML with the same hooks the client uses. */
import { resolveLazy } from './element.ts';
import { attributeName, BOOLEAN, BOOLEANISH, OVERLOADED_BOOLEAN, RESERVED, styleValue } from './dom-props.ts';
import { createFiber, FUNCTION, ROOT, type Fiber, type Root } from './fiber.ts';
import { renderWithHooks, setServerDispatcher, type Dispatcher } from './hooks.ts';
import {
  ACTIVITY,
  CONSUMER,
  CONTEXT,
  ELEMENT,
  FORWARD_REF,
  FRAGMENT,
  isThenable,
  LAZY,
  LEGACY_ELEMENT,
  MEMO,
  PORTAL,
  PROFILER,
  STATIC,
  STRICT_MODE,
  SUSPENSE,
  SUSPENSE_LIST,
  trackThenable,
  type Thenable,
} from './shared.ts';

export const version = '19.3.0';

const VOID = new Set('area base br col embed hr img input keygen link meta param source track wbr'.split(' '));

const escapeText = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' })[c]!);

const hyphenate = (name: string): string =>
  name.startsWith('--') ? name : name.replace(/([A-Z])/g, '-$1').toLowerCase().replace(/^ms-/, '-ms-');

function styleString(style: Record<string, unknown>): string {
  let out = '';
  for (const k in style) {
    const v = styleValue(k, style[k]);
    if (v === '') continue;
    out += (out ? ';' : '') + hyphenate(k) + ':' + v;
  }
  return out;
}

interface Options {
  identifierPrefix?: string;
}

class Renderer {
  ids = 0;
  root: Root;
  fiber: Fiber;
  /** Value of the nearest `<select>`, applied to its options. */
  selectValue: unknown[] | null = null;
  dispatcher: Dispatcher;

  constructor(options: Options = {}) {
    const prefix = options.identifierPrefix ?? '';
    this.root = { idPrefix: prefix, hydrating: false, strict: false } as Root;
    this.fiber = createFiber(ROOT, null, '', {}, null, this.root);
    this.dispatcher = { server: true, useId: () => '_' + prefix + 'R_' + (this.ids++).toString(32) + '_' };
  }

  /** Renders `node`; `text` tracks whether the last output was text, so adjacent texts get a separator. */
  render(node: any, out: string[], text: { last: boolean }): void {
    if (node == null || typeof node === 'boolean' || typeof node === 'function' || typeof node === 'symbol') return;
    if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
      const s = '' + node;
      if (s === '') return;
      if (text.last) out.push('<!-- -->');
      out.push(escapeText(s));
      text.last = true;
      return;
    }
    if (Array.isArray(node)) {
      for (const c of node) this.render(c, out, text);
      return;
    }
    if (typeof node === 'object' && node.$$typeof === undefined && typeof node[Symbol.iterator] === 'function') {
      for (const c of node) this.render(c, out, text);
      return;
    }
    if (isThenable(node)) {
      const t = node as Thenable;
      trackThenable(t);
      if (t.status === 'fulfilled') return this.render(t.value, out, text);
      throw t.status === 'rejected' ? t.reason : t;
    }
    if (node.$$typeof === LAZY) return this.render(resolveLazy(node), out, text);
    if (node.$$typeof === PORTAL) return;
    if (node.$$typeof !== ELEMENT && node.$$typeof !== LEGACY_ELEMENT) throw new Error('Objects are not valid as a React child.');
    this.element(node.type, node.props, out, text);
  }

  element(type: any, props: any, out: string[], text: { last: boolean }): void {
    if (typeof type === 'string') {
      text.last = false;
      this.host(type, props, out);
      text.last = false;
      return;
    }
    if (typeof type === 'function') {
      if (type.prototype?.isReactComponent) {
        const ctx = type.contextType ? type.contextType._currentValue : undefined;
        const inst = new type(props, ctx);
        inst.props = props;
        inst.context = ctx;
        if (inst.state === undefined) inst.state = null;
        if (typeof type.getDerivedStateFromProps === 'function') {
          const partial = type.getDerivedStateFromProps(props, inst.state);
          if (partial != null) inst.state = { ...inst.state, ...partial };
        }
        return this.render(inst.render(), out, text);
      }
      return this.render(this.callComponent(type, props, undefined), out, text);
    }
    if (type === FRAGMENT || type === STRICT_MODE || type === PROFILER || type === SUSPENSE_LIST || type === ACTIVITY) return this.render(props.children, out, text);
    if (type === SUSPENSE) return this.suspense(props, out, text);
    if (typeof type === 'object' && type !== null) {
      switch (type.$$typeof) {
        case CONTEXT: {
          const prev = type._currentValue;
          type._currentValue = props.value;
          try {
            this.render(props.children, out, text);
          } finally {
            type._currentValue = prev;
          }
          return;
        }
        case CONSUMER:
          return this.render(props.children(type._context._currentValue), out, text);
        case FORWARD_REF: {
          const { ref, ...rest } = props;
          return this.render(this.callComponent(type.render, rest, ref ?? null), out, text);
        }
        case MEMO:
          return this.element(type.type, props, out, text);
        case LAZY:
          return this.element(resolveLazy(type), props, out, text);
        case STATIC:
          text.last = false;
          out.push(type.html);
          return;
      }
    }
    throw new Error(`Element type is invalid: got ${type === null ? 'null' : typeof type}.`);
  }

  callComponent(fn: any, props: any, second: any): any {
    const f = createFiber(FUNCTION, fn, '', props, this.fiber, this.root);
    return renderWithHooks(f, fn, props, second);
  }

  suspense(props: any, out: string[], text: { last: boolean }): void {
    const buf: string[] = [];
    const ids = this.ids;
    try {
      this.render(props.children, buf, { last: false });
    } catch (e) {
      if (!isThenable(e)) throw e;
      this.ids = ids;
      out.push('<!--$?-->');
      this.render(props.fallback, out, { last: false });
      out.push('<!--/$-->');
      text.last = false;
      return;
    }
    out.push('<!--$-->', ...buf, '<!--/$-->');
    text.last = false;
  }

  host(type: string, props: any, out: string[]): void {
    let open = '<' + type;
    let inner: string | null = null;
    let children = props.children;
    const prevSelect = this.selectValue;
    if (type === 'select') {
      const v = props.value ?? props.defaultValue;
      this.selectValue = v == null ? null : Array.isArray(v) ? v.map(String) : [String(v)];
    }
    for (const k in props) {
      const v = props[k];
      if (v == null || k === 'children' || (RESERVED.has(k) && k !== 'defaultValue' && k !== 'defaultChecked')) continue;
      if (/^on[A-Z]/.test(k)) continue;
      if (k === 'style') {
        const s = typeof v === 'string' ? v : styleString(v);
        if (s) open += ` style="${escapeText(s)}"`;
        continue;
      }
      if (type === 'textarea' && (k === 'value' || k === 'defaultValue')) {
        children = v;
        continue;
      }
      if (type === 'select' && (k === 'value' || k === 'defaultValue')) continue;
      if (type === 'input' && k === 'defaultValue') {
        if (props.value == null) open += ` value="${escapeText('' + v)}"`;
        continue;
      }
      if (type === 'input' && k === 'defaultChecked') {
        if (props.checked == null && v) open += ' checked=""';
        continue;
      }
      if (k === 'checked' || k === 'selected' || k === 'multiple' || k === 'muted') {
        if (v) open += ` ${k}=""`;
        continue;
      }
      if (typeof v === 'function' || typeof v === 'symbol') continue;
      const attr = attributeName(k);
      if (BOOLEAN.has(k)) {
        if (v) open += ` ${attr}=""`;
        continue;
      }
      if (OVERLOADED_BOOLEAN.has(k)) {
        if (v === true) open += ` ${attr}=""`;
        else if (v !== false) open += ` ${attr}="${escapeText('' + v)}"`;
        continue;
      }
      if (typeof v === 'boolean' && !attr.startsWith('data-') && !attr.startsWith('aria-') && !BOOLEANISH.has(k) && !type.includes('-')) continue;
      open += ` ${attr}="${escapeText('' + v)}"`;
    }
    if (type === 'option' && this.selectValue) {
      const value = props.value != null ? String(props.value) : flattenText(props.children);
      if (this.selectValue.includes(value)) open += ' selected=""';
    }
    if (props.dangerouslySetInnerHTML?.__html != null) inner = '' + props.dangerouslySetInnerHTML.__html;
    out.push(open + '>');
    if (!VOID.has(type)) {
      if (inner !== null) out.push(inner);
      else this.render(children, out, { last: false });
      out.push(`</${type}>`);
    }
    this.selectValue = type === 'select' ? prevSelect : this.selectValue;
  }
}

function flattenText(children: unknown): string {
  if (children == null || typeof children === 'boolean') return '';
  if (Array.isArray(children)) return children.map(flattenText).join('');
  return typeof children === 'object' ? '' : String(children);
}

function renderSync(element: unknown, options?: Options): string {
  const r = new Renderer(options);
  const out: string[] = [];
  setServerDispatcher(r.dispatcher);
  try {
    r.render(element, out, { last: false });
  } finally {
    setServerDispatcher(null);
  }
  return out.join('');
}

export function renderToString(element: unknown, options?: Options): string {
  return renderSync(element, options);
}

export function renderToStaticMarkup(element: unknown, options?: Options): string {
  return renderSync(element, options).replace(/<!--(?: |\$\??|\/\$|\$!)-->/g, '');
}

interface StreamOptions extends Options {
  onShellReady?: () => void;
  onShellError?: (e: unknown) => void;
  onAllReady?: () => void;
  onError?: (e: unknown) => void;
}

export function renderToPipeableStream(element: unknown, options: StreamOptions = {}): { pipe<W extends { write(c: string): unknown; end(): unknown }>(w: W): W; abort(): void } {
  let html: string | null = null;
  let error: unknown = null;
  try {
    html = renderSync(element, options);
  } catch (e) {
    error = e;
  }
  setTimeout(() => {
    if (error) {
      options.onError?.(error);
      options.onShellError?.(error);
      return;
    }
    options.onShellReady?.();
    options.onAllReady?.();
  }, 0);
  return {
    pipe(w) {
      if (html !== null) w.write(html);
      w.end();
      return w;
    },
    abort() {},
  };
}

export async function renderToReadableStream(element: unknown, options: Options = {}): Promise<ReadableStream & { allReady: Promise<void> }> {
  const html = renderSync(element, options);
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(html));
      c.close();
    },
  }) as ReadableStream & { allReady: Promise<void> };
  stream.allReady = Promise.resolve();
  return stream;
}
