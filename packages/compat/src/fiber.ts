export const ROOT = 0;
export const HOST = 1;
export const TEXT = 2;
export const FUNCTION = 3;
export const CLASS = 4;
export const FRAGMENT = 5;
export const PROVIDER = 6;
export const CONSUMER = 7;
export const PORTAL = 8;
export const FORWARD_REF = 9;
export const MEMO = 10;
export const LAZY = 11;
export const SUSPENSE = 12;
export const OFFSCREEN = 13;
export const STATIC = 14;
export const MODE = 15;

export const MOUNTED = 1;
export const DIRTY = 2;
export const PLACEMENT = 4;
export const RERENDER = 8;
export const STRICT = 16;
/** Has effects, refs or lifecycles to run in the commit. */
export const COMMIT = 32;
/** Created in the current render; effects and refs run for the first time. */
export const NEW = 64;
export const HIDDEN = 128;
export const FORCE = 256;
/** Host element whose first children are being reconciled: descendants append in render order. */
export const FRESH = 512;

export const NS_HTML = 0;
export const NS_SVG = 1;
export const NS_MATH = 2;

export interface Root {
  container: Element | DocumentFragment;
  fiber: Fiber;
  idPrefix: string;
  hydrating: boolean;
  onUncaughtError?: (error: unknown) => void;
  onCaughtError?: (error: unknown) => void;
  onRecoverableError?: (error: unknown) => void;
  strict: boolean;
  hydrationIds?: number;
}

export interface Fiber {
  tag: number;
  type: any;
  /** Reconciliation key: `$` + explicit key, or `.` + position. */
  key: string;
  /** Element last rendered without throwing; the same element again means nothing changed. */
  elem: any;
  props: any;
  parent: Fiber | null;
  children: Fiber[];
  index: number;
  /** Host node, text node, or container for roots and portals. */
  dom: any;
  hooks: any[] | null;
  /** Class instance, provider state, suspense state or resolved lazy type. */
  inst: any;
  /** Ref currently attached (host and class fibers). */
  ref: any;
  refCleanup: (() => void) | null;
  depth: number;
  flags: number;
  ns: number;
  root: Root;
  /** Providers this fiber reads. */
  deps: Set<Fiber> | null;
}

export function createFiber(tag: number, type: any, key: string, props: any, parent: Fiber | null, root: Root): Fiber {
  return {
    tag,
    type,
    key,
    elem: undefined,
    props,
    parent,
    children: [],
    index: 0,
    dom: null,
    hooks: null,
    inst: null,
    ref: null,
    refCleanup: null,
    depth: parent ? parent.depth + 1 : 0,
    flags: MOUNTED | NEW | (parent ? parent.flags & STRICT : root.strict ? STRICT : 0),
    ns: parent ? parent.ns : 0,
    root,
    deps: null,
  };
}

export const isHostParent = (f: Fiber): boolean => f.tag === HOST || f.tag === ROOT || f.tag === PORTAL;

/** DOM node children of `f` are inserted into. */
export function hostParentDom(f: Fiber): any {
  let p = f.parent;
  while (p && !isHostParent(p)) p = p.parent;
  return p ? p.dom : null;
}

/** First host node of `f` in document order, skipping portals. */
export function firstHostNode(f: Fiber): Node | null {
  if (f.tag === HOST || f.tag === TEXT || f.tag === STATIC) return f.dom;
  if (f.tag === PORTAL) return null;
  for (const c of f.children) {
    const n = firstHostNode(c);
    if (n) return n;
  }
  return null;
}

/** Node to insert `f`'s nodes before: the next sibling host node that is already in place. */
export function hostSibling(f: Fiber): Node | null {
  let node = f;
  for (;;) {
    const p = node.parent;
    if (!p) return null;
    for (let i = node.index + 1; i < p.children.length; i++) {
      const s = p.children[i]!;
      if (s.flags & PLACEMENT) continue;
      const n = placedHostNode(s);
      if (n) return n;
    }
    if (isHostParent(p)) return null;
    node = p;
  }
}

function placedHostNode(f: Fiber): Node | null {
  if (f.tag === HOST || f.tag === TEXT || f.tag === STATIC) return f.dom && f.dom.parentNode ? f.dom : null;
  if (f.tag === PORTAL) return null;
  for (const c of f.children) {
    if (c.flags & PLACEMENT) continue;
    const n = placedHostNode(c);
    if (n) return n;
  }
  return null;
}

/** Calls `fn` for each top-level host node of `f` (portals excluded). */
export function forEachHostNode(f: Fiber, fn: (n: any, owner: Fiber) => void): void {
  if (f.tag === HOST || f.tag === TEXT || f.tag === STATIC) {
    if (f.dom) fn(f.dom, f);
    return;
  }
  if (f.tag === PORTAL) return;
  for (const c of f.children) forEachHostNode(c, fn);
}
