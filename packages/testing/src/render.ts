import { createRoot, flush, type JSX } from '@surgijs/core';
import { insert } from '@surgijs/core/internal';

/** What `render` mounts: a tag name or an HTML string, or the result of JSX (a node, or a function returning one). */
export type Renderable = JSX.Element;

export interface RenderOptions {
  /** Properties set on an element made from a tag name, before it connects. Names the element lacks become attributes. */
  props?: Record<string, unknown>;
  /** Where to mount; defaults to a new `<div>` in `document.body`. */
  container?: HTMLElement;
}

export interface RenderResult<E extends Element = Element> {
  container: HTMLElement;
  /** The first element in the container. */
  element: E;
  /** The first match for `selector`, looking inside open shadow roots too. */
  query<T extends Element = Element>(selector: string): T | null;
  /** Every match for `selector` in document order, looking inside open shadow roots too. */
  queryAll<T extends Element = Element>(selector: string): T[];
  /** Like `query`, but throws when nothing matches. */
  get<T extends Element = Element>(selector: string): T;
  /** The text content of the container and the shadow roots under it, with whitespace collapsed. */
  text(): string;
  flush(): void;
  /** Disposes the component tree made by a function `ui`, removes the nodes and, for a container made by `render`, the container. */
  unmount(): void;
}

const mounted = new Set<() => void>();

function collect(root: ParentNode, selector: string, out: Element[]): Element[] {
  for (const el of root.querySelectorAll('*')) {
    if (el.matches(selector)) out.push(el);
    if (el.shadowRoot) collect(el.shadowRoot, selector, out);
  }
  return out;
}

function textOf(node: Node): string {
  if (node.nodeType === 3) return (node as Text).data;
  let out = '';
  const el = node as Element;
  for (const child of el.shadowRoot ? [...el.shadowRoot.childNodes, ...el.childNodes] : el.childNodes) {
    if (child.nodeName !== 'STYLE' && child.nodeName !== 'SCRIPT') out += textOf(child);
  }
  return out;
}

/** Calls a function view once, untracked, so a view that reads signals is not rebuilt; a getter it returns is mounted reactively. */
function make(ui: Renderable, props: Record<string, unknown> | undefined): unknown {
  if (typeof ui === 'function') return ui();
  if (typeof ui !== 'string') return ui;
  if (ui.includes('<')) {
    const t = document.createElement('template');
    t.innerHTML = ui;
    return [...t.content.childNodes];
  }
  const el = document.createElement(ui);
  for (const k in props) {
    const v = props[k];
    if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Mounts `ui` in the document and flushes, so the first render is in the DOM when the call returns.
 * Call `unmount()` when done, or load `@surgijs/testing/setup` to unmount everything after each test.
 */
export function render<E extends Element = Element>(ui: Renderable, { props, container: given }: RenderOptions = {}): RenderResult<E> {
  const container = given ?? document.body.appendChild(document.createElement('div'));
  const start = document.createComment('');
  const end = document.createComment('');
  container.append(start, end);
  let dispose = (): void => {};
  const teardown = (): void => {
    try {
      dispose();
    } finally {
      for (let n: ChildNode | null = start; n; ) {
        const next: ChildNode | null = n.nextSibling;
        n.remove();
        if (n === end) break;
        n = next;
      }
      if (!given) container.remove();
    }
  };
  try {
    createRoot((d) => {
      dispose = d;
      insert(container, make(ui, props), end);
    });
    flush();
  } catch (error) {
    try {
      teardown();
    } catch {
      // The error that made the render fail is the one to report.
    }
    throw error;
  }

  const unmount = (): void => {
    if (!mounted.delete(unmount)) return;
    teardown();
  };
  mounted.add(unmount);

  const queryAll = <T extends Element>(selector: string): T[] => collect(container, selector, []) as T[];
  return {
    container,
    get element() {
      return container.firstElementChild as E;
    },
    queryAll,
    query: <T extends Element>(selector: string) => (queryAll<T>(selector)[0] ?? null) as T | null,
    get(selector) {
      const el = queryAll(selector)[0];
      if (!el) throw new Error(`No element matches "${selector}".`);
      return el as never;
    },
    text: () => textOf(container).replace(/\s+/g, ' ').trim(),
    flush,
    unmount,
  };
}

/** Unmounts everything `render` mounted. A view whose teardown throws does not stop the others; the errors are rethrown together. */
export function cleanup(): void {
  const errors: unknown[] = [];
  for (const unmount of [...mounted]) {
    try {
      unmount();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, `${errors.length} views failed to unmount`);
}
