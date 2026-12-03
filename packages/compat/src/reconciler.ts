import { listen, listenToAll, isDiscreteEvent } from './events.ts';
import { makeElement, resolveLazy, withDefaults } from './element.ts';
import { MATH_NS, setProps, SVG_NS, track, updateSelect } from './dom-props.ts';
import {
  CLASS,
  COMMIT,
  CONSUMER,
  createFiber,
  DIRTY,
  FORCE,
  forEachHostNode,
  FORWARD_REF,
  FRAGMENT,
  FRESH,
  FUNCTION,
  HIDDEN,
  HOST,
  hostSibling,
  isHostParent,
  LAZY,
  MEMO,
  MODE,
  MOUNTED,
  NS_HTML,
  NS_MATH,
  NS_SVG,
  OFFSCREEN,
  PLACEMENT,
  PORTAL,
  PROVIDER,
  RERENDER,
  ROOT,
  STATIC,
  STRICT,
  SUSPENSE,
  TEXT,
  type Fiber,
  type Root,
} from './fiber.ts';
import {
  ACTIVITY as ACTIVITY_TYPE,
  CONSUMER as CONSUMER_TYPE,
  CONTEXT as CONTEXT_TYPE,
  ELEMENT,
  FORWARD_REF as FORWARD_REF_TYPE,
  FRAGMENT as FRAGMENT_TYPE,
  isThenable,
  LAZY as LAZY_TYPE,
  LEGACY_ELEMENT,
  MEMO as MEMO_TYPE,
  PORTAL as PORTAL_TYPE,
  PROFILER,
  shallowEqual,
  STATIC as STATIC_TYPE,
  STRICT_MODE,
  SUSPENSE as SUSPENSE_TYPE,
  SUSPENSE_LIST,
  trackThenable,
  type Thenable,
} from './shared.ts';
import { EFFECT, INSERTION, LAYOUT, PASSIVE, renderWithHooks, type EffectHook } from './hooks.ts';

const ARRAY = Symbol('array');
const EMPTY: never[] = [];

/* ------------------------------------------------------------------ scheduler state */

const dirtyQueue: Fiber[] = [];
let commitList: Fiber[] = [];
let deletions: Fiber[] = [];
let commitCallbacks: (() => void)[] = [];
let pendingPassive: Fiber[] = [];
let pendingPassiveUnmount: (() => void)[] = [];
let strictMounts: Fiber[] = [];

/** Innermost fiber whose render started and has not finished; set when a render throws. */
let wip: Fiber | null = null;
let rendering = false;
let committing = false;
let flushingPassive = false;
let microScheduled = false;
let macroScheduled = false;
let passiveScheduled = false;
let syncRequested = false;
let discreteDepth = 0;
let flushSyncDepth = 0;
export let actDepth = 0;

const macrotask: (fn: () => void) => void = (() => {
  const g = globalThis as any;
  if (typeof g.setImmediate === 'function') {
    const si = g.setImmediate;
    return (fn) => si(fn);
  }
  if (typeof g.MessageChannel === 'function') {
    const ch = new g.MessageChannel();
    const queue: (() => void)[] = [];
    ch.port1.onmessage = () => queue.shift()?.();
    return (fn) => {
      queue.push(fn);
      ch.port2.postMessage(null);
    };
  }
  const st = g.setTimeout;
  return (fn) => st(fn, 0);
})();

export const nextMacrotask = (): Promise<void> => new Promise((r) => macrotask(r));

function isSyncUpdate(): boolean {
  if (discreteDepth || flushSyncDepth || committing) return true;
  const ev = typeof window !== 'undefined' ? (window as any).event : undefined;
  return !!ev && isDiscreteEvent(ev.type);
}

export function runDiscrete<T>(discrete: boolean, fn: () => T): T {
  if (discrete) discreteDepth++;
  try {
    return fn();
  } finally {
    if (discrete) discreteDepth--;
  }
}

function markDirty(f: Fiber): void {
  if (!(f.flags & DIRTY)) {
    f.flags |= DIRTY;
    queuePush(f);
  }
}

/* Min-heap over (depth, enqueue order): parents render before their descendants, and a mount that
   dirties hundreds of fibers from layout effects stays O(n log n). */
const dirtySeq: number[] = [];
let enqueued = 0;

function before(i: number, j: number): boolean {
  const di = dirtyQueue[i]!.depth;
  const dj = dirtyQueue[j]!.depth;
  return di < dj || (di === dj && dirtySeq[i]! < dirtySeq[j]!);
}

function swap(i: number, j: number): void {
  const f = dirtyQueue[i]!;
  dirtyQueue[i] = dirtyQueue[j]!;
  dirtyQueue[j] = f;
  const s = dirtySeq[i]!;
  dirtySeq[i] = dirtySeq[j]!;
  dirtySeq[j] = s;
}

function queuePush(f: Fiber): void {
  let i = dirtyQueue.length;
  dirtyQueue.push(f);
  dirtySeq.push(enqueued++);
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (!before(i, p)) break;
    swap(i, p);
    i = p;
  }
}

function queuePop(): Fiber {
  const top = dirtyQueue[0]!;
  const last = dirtyQueue.length - 1;
  swap(0, last);
  dirtyQueue.pop();
  dirtySeq.pop();
  for (let i = 0; ; ) {
    const l = 2 * i + 1;
    if (l >= last) break;
    const c = l + 1 < last && before(l + 1, l) ? l + 1 : l;
    if (!before(c, i)) break;
    swap(c, i);
    i = c;
  }
  if (!last) enqueued = 0;
  return top;
}

/** Fiber whose function body is running. */
export let renderingFiber: Fiber | null = null;
export function setRenderingFiber(f: Fiber | null): void {
  renderingFiber = f;
}

export function scheduleFiber(f: Fiber, sync = false): void {
  if (!(f.flags & MOUNTED)) return;
  if (f === renderingFiber) {
    f.flags |= RERENDER;
    return;
  }
  markDirty(f);
  requestWork(sync || isSyncUpdate());
}

function requestWork(sync: boolean): void {
  if (sync) syncRequested = true;
  if (rendering || committing) return;
  if (sync) {
    if (!microScheduled) {
      microScheduled = true;
      queueMicrotask(() => {
        microScheduled = false;
        scheduledWork();
      });
    }
  } else if (!macroScheduled) {
    macroScheduled = true;
    macrotask(() => {
      macroScheduled = false;
      scheduledWork();
    });
  }
}

function scheduledWork(): void {
  try {
    performWork();
  } catch (e) {
    reportUncaught(e);
  }
}

function schedulePassive(): void {
  if (passiveScheduled) return;
  passiveScheduled = true;
  macrotask(() => {
    passiveScheduled = false;
    try {
      if (flushPassiveEffects() && dirtyQueue.length) performWork();
    } catch (e) {
      reportUncaught(e);
    }
  });
}

/** Renders and commits every pending update, then repeats for updates the commit scheduled. */
export function performWork(): void {
  if (rendering || committing) return;
  let error: unknown;
  let failed = false;
  try {
    for (let loops = 0; ; loops++) {
      flushPassiveEffects();
      if (!dirtyQueue.length) break;
      if (loops > 1000) throw new Error('Maximum update depth exceeded. This can happen when a component repeatedly calls setState inside componentWillUpdate or componentDidUpdate. React limits the number of nested updates to prevent infinite loops.');
      const sync = syncRequested;
      syncRequested = false;
      renderQueue();
      commitRoot();
      if (!sync && !actDepth) break;
    }
  } catch (e) {
    failed = true;
    error = e;
    rendering = false;
    commitList = [];
    segments = 0;
    try {
      commitRoot();
    } catch {
      // the render error is the one reported
    }
  }
  if (pendingPassive.length || pendingPassiveUnmount.length || strictMounts.length) schedulePassive();
  if (dirtyQueue.length && !failed) requestWork(syncRequested);
  if (failed) throw error;
}

export function flushSyncWork(): void {
  performWork();
}

export function flushSync<T>(fn?: () => T): T {
  flushSyncDepth++;
  let result: T;
  try {
    result = fn ? fn() : (undefined as T);
  } finally {
    flushSyncDepth--;
  }
  if (!rendering && !committing) {
    syncRequested = true;
    performWork();
  }
  return result;
}

export function batchedUpdates<A, R>(fn: (a: A) => R, a: A): R {
  return fn(a);
}

/* ------------------------------------------------------------------ act */

function flushActWork(): void {
  for (let i = 0; i < 1000; i++) {
    syncRequested = true;
    performWork();
    if (!flushPassiveEffects() && !dirtyQueue.length) return;
  }
}

export function act<T>(callback: () => T): any {
  actDepth++;
  let result: any;
  try {
    result = callback();
  } catch (e) {
    try {
      flushActWork();
    } finally {
      actDepth--;
    }
    throw e;
  }
  if (isThenable(result)) {
    return {
      then(resolve: (v: any) => void, reject: (e: unknown) => void) {
        result.then(
          async (v: any) => {
            try {
              for (let i = 0; i < 100; i++) {
                flushActWork();
                await nextMacrotask();
                if (!dirtyQueue.length && !pendingPassive.length) break;
              }
              flushActWork();
            } catch (e) {
              actDepth--;
              reject(e);
              return;
            }
            actDepth--;
            resolve(v);
          },
          (e: unknown) => {
            try {
              flushActWork();
            } catch {
              // the callback's own error wins
            }
            actDepth--;
            reject(e);
          },
        );
      },
    };
  }
  try {
    flushActWork();
  } finally {
    actDepth--;
  }
  return {
    then(resolve: (v: any) => void) {
      resolve(result);
    },
  };
}

/* ------------------------------------------------------------------ render */

function renderQueue(): void {
  rendering = true;
  try {
    while (dirtyQueue.length) {
      const f = queuePop();
      if (!(f.flags & DIRTY)) continue;
      if (!(f.flags & MOUNTED)) {
        f.flags &= ~DIRTY;
        continue;
      }
      if (profilerCount) for (let p = f.parent; p; p = p.parent) if (p.tag === MODE && p.type === PROFILER) profiled.add(p);
      const start = commitList.length;
      renderSafely(f);
      if (commitList.length > start) segments++;
    }
  } finally {
    rendering = false;
  }
}

/** Fibers rendered from the queue in the current pass that added work to `commitList`. */
let segments = 0;

function treePath(f: Fiber): number[] {
  const path: number[] = [];
  for (let p: Fiber | null = f; p && p.parent; p = p.parent) path.push(p.index);
  return path.reverse();
}

/** Post-order comparison of tree paths: children before their parent, siblings by index. */
function postOrder(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return b.length - a.length;
}

/**
 * Effects commit in tree post-order, as React's commit walk does. A pass that rendered several
 * fibers from the queue appends their work in render order, so the list is sorted then.
 */
function orderCommitList(list: Fiber[]): Fiber[] {
  const many = segments > 1;
  segments = 0;
  if (!many || list.length < 2) return list;
  const keyed = list.map((f) => ({ f, path: treePath(f) }));
  keyed.sort((x, y) => postOrder(x.path, y.path));
  return keyed.map((k) => k.f);
}

/** Profilers whose subtree rendered in the current pass; `onRender` runs for each at commit. */
let profiled = new Set<Fiber>();
let profilerCount = 0;

function commitProfilers(): void {
  const list = profiled;
  profiled = new Set();
  const now = typeof performance === 'object' ? performance.now() : Date.now();
  for (const f of list) {
    if (!(f.flags & MOUNTED)) continue;
    const phase = f.inst ? 'update' : 'mount';
    f.inst ??= {};
    const onRender = f.props.onRender;
    if (typeof onRender === 'function') guard(() => onRender(f.props.id, phase, 0, 0, now, now));
  }
}

function renderSafely(f: Fiber): void {
  let target: Fiber | null = f;
  while (target) {
    wip = null;
    try {
      updateFiber(target, target.props);
      return;
    } catch (e) {
      const thrower = wip ?? target;
      wip = null;
      renderingFiber = null;
      target = capture(thrower, e);
    }
  }
}

/**
 * Finds the boundary for a value thrown while rendering `thrower` and returns the fiber to render
 * again, or null when the tree waits for a suspended render without a boundary.
 */
function capture(thrower: Fiber, value: unknown): Fiber | null {
  if (isThenable(value)) {
    for (let p: Fiber | null = thrower; p; p = p.parent) {
      if (p.tag !== SUSPENSE || (p.flags & MOUNTED) === 0) continue;
      if (p.inst?.renderingFallback) continue;
      suspend(p, value, thrower);
      p.flags |= DIRTY;
      return p;
    }
    const retry = thrower;
    const ping = (): void => {
      if (retry.flags & MOUNTED) scheduleFiber(retry);
    };
    value.then(ping, ping);
    return null;
  }
  for (let p: Fiber | null = thrower; p; p = p.parent) {
    if (p.tag !== CLASS || !(p.flags & MOUNTED) || !p.inst) continue;
    const t = p.type;
    if (typeof t.getDerivedStateFromError !== 'function' && typeof p.inst.componentDidCatch !== 'function') continue;
    if (p.inst._capturing) continue;
    p.inst._error = { value };
    p.flags |= DIRTY | FORCE;
    return p;
  }
  // Uncaught: the root unmounts, as React 19 does.
  let top: Fiber = thrower;
  while (top.parent) top = top.parent;
  for (const c of top.children) deleteFiber(c);
  top.children = [];
  throw value;
}

/** Marks `boundary` suspended on `value`; the boundary and the fiber that threw render again once it settles. */
function suspend(boundary: Fiber, value: Thenable<unknown>, thrower: Fiber | null): void {
  const state: SuspenseState = (boundary.inst ??= newSuspenseState());
  state.thrown = value;
  const ping = (): void => {
    if (thrower && thrower !== boundary && thrower.flags & MOUNTED) markDirty(thrower);
    if (boundary.flags & MOUNTED) scheduleFiber(boundary);
  };
  value.then(ping, ping);
}

function updateFiber(f: Fiber, next: any): void {
  const prevWip = wip;
  wip = f;
  const prev = f.props;
  const dirty = (f.flags & (DIRTY | FORCE)) !== 0;
  f.props = next;
  f.flags &= ~DIRTY;
  switch (f.tag) {
    case FUNCTION:
      reconcileChildren(f, renderWithHooks(f, f.type, next, undefined));
      break;
    case FORWARD_REF:
      renderForwardRef(f, f.type.render, next);
      break;
    case MEMO:
      updateMemo(f, next, dirty);
      break;
    case HOST:
      updateHost(f, prev, next);
      break;
    case TEXT:
      if (!f.dom) {
        f.dom = claimText(f, '' + next) ?? document.createTextNode('' + next);
        f.dom.__rf = f;
      } else if (prev !== next) f.dom.nodeValue = '' + next;
      break;
    case FRAGMENT:
      reconcileChildren(f, f.type === ARRAY ? next : next.children);
      break;
    case MODE:
      if (f.type === PROFILER) {
        profiled.add(f);
        profilerCount++;
      }
      reconcileChildren(f, next.mode === 'hidden' ? null : next.children);
      break;
    case PROVIDER: {
      const value = next.value;
      if (!f.inst) f.inst = { value, consumers: new Set<Fiber>() };
      else if (!Object.is(f.inst.value, value)) {
        f.inst.value = value;
        for (const c of f.inst.consumers as Set<Fiber>) if (c.flags & MOUNTED) markDirty(c);
      }
      reconcileChildren(f, next.children);
      break;
    }
    case CONSUMER: {
      const fn = next.children;
      reconcileChildren(f, typeof fn === 'function' ? fn(readContext(f, f.type._context)) : null);
      break;
    }
    case PORTAL:
      if (!f.dom) {
        f.dom = next.containerInfo;
        listenToAll(f.dom);
      }
      reconcileChildren(f, next.children);
      break;
    case CLASS:
      updateClass(f, prev, next, dirty);
      break;
    case LAZY: {
      const resolved = resolveLazy(f.type);
      reconcileChildren(f, makeElement(resolved, null, next));
      break;
    }
    case SUSPENSE:
      updateSuspense(f, next);
      break;
    case OFFSCREEN:
      reconcileChildren(f, next);
      break;
    case STATIC:
      if (!f.dom) {
        f.dom = claimStatic(f) ?? cloneStatic(f.type);
        f.dom.__rf = f;
      }
      break;
    case ROOT:
      if (!f.inst) {
        f.inst = { cleared: true };
        if (!f.root.hydrating) clearContainer(f.dom);
      }
      reconcileChildren(f, next.children);
      if (f.root.hydrating) finishHydration(f);
      break;
  }
  if (f.flags & COMMIT && !(f.flags & IN_LIST)) {
    f.flags |= IN_LIST;
    commitList.push(f);
  }
  wip = prevWip;
}

const IN_LIST = 1 << 12;

function renderForwardRef(f: Fiber, render: (p: any, r: any) => any, next: any): void {
  let props = next;
  let ref = null;
  if ('ref' in next) {
    ref = next.ref;
    props = {};
    for (const k in next) if (k !== 'ref') props[k] = next[k];
  }
  reconcileChildren(f, renderWithHooks(f, render, props, ref));
}

function updateMemo(f: Fiber, next: any, dirty: boolean): void {
  const memoType = f.type;
  if (!dirty && f.inst !== null && f.elem !== undefined) {
    const compare = memoType.compare ?? shallowEqual;
    if (compare(f.inst.props, next)) return;
  }
  const inner = memoType.type;
  if (typeof inner === 'function' && !inner.prototype?.isReactComponent) reconcileChildren(f, renderWithHooks(f, inner, next, undefined));
  else if (inner && inner.$$typeof === FORWARD_REF_TYPE) renderForwardRef(f, inner.render, next);
  else reconcileChildren(f, makeElement(inner, null, next));
  f.inst = { props: next };
}

/* ------------------------------------------------------------------ children */

function tagFor(type: any): number {
  if (typeof type === 'string') return HOST;
  if (typeof type === 'function') return type.prototype?.isReactComponent ? CLASS : FUNCTION;
  if (type === FRAGMENT_TYPE) return FRAGMENT;
  if (type === SUSPENSE_TYPE) return SUSPENSE;
  if (type === STRICT_MODE || type === PROFILER || type === ACTIVITY_TYPE || type === SUSPENSE_LIST) return MODE;
  if (typeof type === 'object' && type !== null) {
    switch (type.$$typeof) {
      case CONTEXT_TYPE:
        return PROVIDER;
      case CONSUMER_TYPE:
        return CONSUMER;
      case FORWARD_REF_TYPE:
        return FORWARD_REF;
      case MEMO_TYPE:
        return MEMO;
      case LAZY_TYPE:
        return LAZY;
      case STATIC_TYPE:
        return STATIC;
    }
  }
  const got = type === null ? 'null' : Array.isArray(type) ? 'array' : typeof type === 'object' ? 'object' : typeof type;
  throw new Error(
    `Element type is invalid: expected a string (for built-in components) or a class/function (for composite components) but got: ${got}.`,
  );
}

function invalidChild(c: any): Error {
  const s = String(c);
  return new Error(
    `Objects are not valid as a React child (found: ${s === '[object Object]' ? 'object with keys {' + Object.keys(c).join(', ') + '}' : s}). If you meant to render a collection of children, use an array instead.`,
  );
}

function unwrapThenable(t: Thenable): any {
  trackThenable(t);
  if (t.status === 'fulfilled') return t.value;
  if (t.status === 'rejected') throw t.reason;
  throw t;
}

function reconcileChildren(parent: Fiber, raw: any): void {
  if (raw !== null && typeof raw === 'object' && raw.$$typeof === ELEMENT && raw.type === FRAGMENT_TYPE && raw.key === null) raw = raw.props.children;
  let items: any[];
  if (Array.isArray(raw)) items = raw;
  else if (raw == null || typeof raw === 'boolean') items = EMPTY;
  else if (typeof raw === 'object' && raw.$$typeof === undefined && typeof raw[Symbol.iterator] === 'function') items = Array.from(raw);
  else items = [raw];
  const old = parent.children;
  if (!items.length && !old.length) return;
  const next: Fiber[] = [];
  const elems: any[] = [];
  let map: Map<string, Fiber> | null = null;
  let oi = 0;
  let lastPlaced = 0;
  for (let i = 0; i < items.length; i++) {
    let c = items[i];
    while (c !== null && typeof c === 'object' && c.$$typeof === LAZY_TYPE) c = resolveLazy(c);
    if (c !== null && typeof c === 'object' && c.$$typeof === undefined && isThenable(c)) c = unwrapThenable(c);
    if (c == null || typeof c === 'boolean' || typeof c === 'function' || typeof c === 'symbol') continue;
    let key: string;
    let tag: number;
    let type: any = null;
    const t = typeof c;
    if (t === 'string' || t === 'number' || t === 'bigint') {
      key = '.' + i;
      tag = TEXT;
    } else if (c.$$typeof === ELEMENT || c.$$typeof === LEGACY_ELEMENT) {
      key = c.key != null ? '$' + c.key : '.' + i;
      type = c.type;
      tag = -1;
    } else if (c.$$typeof === PORTAL_TYPE) {
      key = c.key != null ? '$' + c.key : '.' + i;
      tag = PORTAL;
      type = PORTAL_TYPE;
    } else if (Array.isArray(c) || (c.$$typeof === undefined && typeof c[Symbol.iterator] === 'function')) {
      if (!Array.isArray(c)) c = Array.from(c);
      key = '.' + i;
      tag = FRAGMENT;
      type = ARRAY;
    } else throw invalidChild(c);

    let match: Fiber | undefined;
    if (map === null) {
      if (oi < old.length && old[oi]!.key === key) match = old[oi++];
      else {
        map = new Map();
        for (let j = oi; j < old.length; j++) map.set(old[j]!.key, old[j]!);
      }
    }
    if (map !== null) {
      match = map.get(key);
      if (match) map.delete(key);
    }
    let fiber: Fiber;
    const same =
      match !== undefined &&
      (tag === TEXT
        ? match.tag === TEXT
        : tag === PORTAL
          ? match.tag === PORTAL && match.dom === c.containerInfo
          : tag === FRAGMENT
            ? match.tag === FRAGMENT && match.type === ARRAY
            : match.type === type && match.tag !== TEXT);
    if (same) {
      fiber = match!;
      if (fiber.index < lastPlaced) fiber.flags |= PLACEMENT;
      else lastPlaced = fiber.index;
    } else {
      if (match) deleteFiber(match);
      if (tag === -1) tag = tagFor(type);
      const props = tag === TEXT ? c : tag === PORTAL || tag === FRAGMENT ? c : c.props;
      fiber = createFiber(tag, type, key, props, parent, parent.root);
      if (tag === MODE && type === STRICT_MODE) fiber.flags |= STRICT;
      fiber.flags |= PLACEMENT;
    }
    fiber.index = next.length;
    next.push(fiber);
    elems.push(c);
  }
  if (map) map.forEach(deleteFiber);
  else for (let j = oi; j < old.length; j++) deleteFiber(old[j]!);
  parent.children = next;
  for (let j = 0; j < next.length; j++) {
    const fiber = next[j]!;
    const c = elems[j];
    if (fiber.elem !== c || fiber.flags & DIRTY) {
      const props = fiber.tag === TEXT || fiber.tag === PORTAL || (fiber.tag === FRAGMENT && fiber.type === ARRAY) ? c : c.props;
      updateFiber(fiber, props);
      fiber.elem = c;
    }
    if (fiber.flags & PLACEMENT) {
      fiber.flags &= ~PLACEMENT;
      place(fiber);
    }
  }
}

function deleteFiber(f: Fiber): void {
  markUnmounted(f);
  deletions.push(f);
}

function markUnmounted(f: Fiber): void {
  f.flags &= ~MOUNTED;
  for (const c of f.children) markUnmounted(c);
}

function place(f: Fiber): void {
  let host = f.parent;
  while (host && !isHostParent(host)) host = host.parent;
  if (host && host.flags & FRESH) {
    // Nodes of a composite were appended when its own host children were placed.
    if (f.tag === HOST || f.tag === TEXT || f.tag === STATIC) host.dom.appendChild(f.dom);
    return;
  }
  const parentDom = host ? host.dom : null;
  if (!parentDom) return;
  const before = hostSibling(f);
  if (f.root.hydrating) {
    // Claimed server nodes are already in order; nodes created for a mismatch go before the next unclaimed one.
    const cursor = hydrationCursor.get(parentDom);
    forEachHostNode(f, (n) => {
      if (n.parentNode !== parentDom) parentDom.insertBefore(n, cursor ?? before);
    });
    return;
  }
  forEachHostNode(f, (n) => {
    if (n.parentNode !== parentDom || n.nextSibling !== before) parentDom.insertBefore(n, before);
  });
}

/* ------------------------------------------------------------------ host */

const TEXTISH = (v: unknown): boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint';

function updateHost(f: Fiber, prev: any, next: any): void {
  let dom = f.dom;
  const mount = !dom;
  const type: string = f.type;
  if (mount) {
    const ns = type === 'svg' ? NS_SVG : type === 'math' ? NS_MATH : f.ns;
    dom = claimElement(f);
    if (!dom) {
      dom =
        ns === NS_SVG
          ? document.createElementNS(SVG_NS, type)
          : ns === NS_MATH
            ? document.createElementNS(MATH_NS, type)
            : next.is != null
              ? document.createElement(type, { is: next.is })
              : document.createElement(type);
    }
    dom.__rf = f;
    f.dom = dom;
    f.ns = type === 'foreignObject' ? NS_HTML : ns;
    if (next.autoFocus && (type === 'input' || type === 'button' || type === 'select' || type === 'textarea')) {
      commitCallbacks.push(() => {
        if (f.flags & MOUNTED) dom.focus();
      });
    }
  } else setProps(dom, type, prev, next, f.ns === NS_SVG && type !== 'foreignObject', listen);
  const html = next.dangerouslySetInnerHTML;
  const ch = next.children;
  if (html != null) {
    if (f.children.length) {
      f.children.forEach(deleteFiber);
      f.children = [];
    }
    const h = html.__html ?? '';
    if ((mount && !f.root.hydrating) || (!mount && prev.dangerouslySetInnerHTML?.__html !== h)) dom.innerHTML = h;
  } else if (TEXTISH(ch)) {
    const s = '' + ch;
    const hadChildren = f.children.length > 0;
    if (hadChildren) {
      f.children.forEach(deleteFiber);
      f.children = [];
    }
    if (mount) {
      if (f.root.hydrating && dom.textContent === s) {
        // adopted as is
      } else if (s !== '' || f.root.hydrating) dom.textContent = s;
    } else if (hadChildren || prev.dangerouslySetInnerHTML != null || !TEXTISH(prev.children) || '' + prev.children !== s) dom.textContent = s;
  } else {
    if (!mount && (prev.dangerouslySetInnerHTML != null || TEXTISH(prev.children))) dom.textContent = '';
    if (mount && f.root.hydrating) beginHydrateChildren(f);
    if (mount && !f.root.hydrating) {
      f.flags |= FRESH;
      try {
        reconcileChildren(f, ch);
      } finally {
        f.flags &= ~FRESH;
      }
    } else reconcileChildren(f, ch);
    if (mount && f.root.hydrating) endHydrateChildren(f);
  }
  if (mount) {
    setProps(dom, type, null, next, f.ns === NS_SVG || (type === 'foreignObject'), listen);
    if (type === 'input' || type === 'textarea' || type === 'select') track(dom);
  }
  if (type === 'select') updateSelect(dom, mount ? null : prev, next);
  if (next.ref !== f.ref || (f.ref != null && next.ref == null)) f.flags |= COMMIT;
}

function clearContainer(container: any): void {
  if (container.nodeType === 9) {
    const body = container.body;
    if (body) body.textContent = '';
    return;
  }
  container.textContent = '';
}

function cloneStatic(type: any): Node {
  let t: HTMLTemplateElement | null = type.tmpl;
  if (!t) {
    t = document.createElement('template');
    t.innerHTML = type.ns === NS_SVG ? `<svg>${type.html}</svg>` : type.html;
    type.tmpl = t;
  }
  const root = type.ns === NS_SVG ? t.content.firstChild!.firstChild! : t.content.firstChild!;
  return root.cloneNode(true);
}

/* ------------------------------------------------------------------ hydration */

const hydrationCursor = new WeakMap<object, Node | null>();

function nextHydratable(n: Node | null): Node | null {
  while (n && n.nodeType !== 1 && n.nodeType !== 3) n = n.nextSibling;
  return n;
}

function cursorFor(f: Fiber): [any, Node | null] | null {
  if (!f.root.hydrating) return null;
  let p = f.parent;
  while (p && p.tag !== HOST && p.tag !== ROOT && p.tag !== PORTAL) p = p.parent;
  if (!p || p.tag === PORTAL) return null;
  const parentDom = p.dom;
  const c = hydrationCursor.has(parentDom) ? hydrationCursor.get(parentDom)! : parentDom.firstChild;
  return [parentDom, nextHydratable(c)];
}

function claimElement(f: Fiber): any {
  const c = cursorFor(f);
  if (!c) return null;
  const [parentDom, node] = c;
  if (node && node.nodeType === 1 && (node as Element).localName === (f.type as string).toLowerCase()) {
    hydrationCursor.set(parentDom, node.nextSibling);
    for (const a of Array.from((node as Element).attributes)) if (!(attributeProp(a.name) in f.props)) (node as Element).removeAttribute(a.name);
    return node;
  }
  return null;
}

const attributeProp = (name: string): string => (name === 'class' ? 'className' : name === 'for' ? 'htmlFor' : name);

function claimText(f: Fiber, text: string): any {
  const c = cursorFor(f);
  if (!c) return null;
  const [parentDom, node] = c;
  if (node && node.nodeType === 3) {
    hydrationCursor.set(parentDom, node.nextSibling);
    if (node.nodeValue !== text) node.nodeValue = text;
    return node;
  }
  return null;
}

function claimStatic(f: Fiber): any {
  const c = cursorFor(f);
  if (!c) return null;
  const [parentDom, node] = c;
  if (node && node.nodeType === 1) {
    hydrationCursor.set(parentDom, node.nextSibling);
    return node;
  }
  return null;
}

function beginHydrateChildren(f: Fiber): void {
  hydrationCursor.set(f.dom, f.dom.firstChild);
}

/** Removes server nodes no fiber claimed. */
function endHydrateChildren(f: Fiber): void {
  const dom = f.dom;
  let n = hydrationCursor.get(dom) ?? null;
  hydrationCursor.delete(dom);
  while (n) {
    const next: Node | null = n.nextSibling;
    if (n.nodeType === 1 || n.nodeType === 3) dom.removeChild(n);
    n = next;
  }
}

function finishHydration(f: Fiber): void {
  hydrationCursor.delete(f.dom);
  f.root.hydrating = false;
}

/* ------------------------------------------------------------------ context */

export function readContext(f: Fiber, ctx: any): any {
  for (let p = f.parent; p; p = p.parent) {
    if (p.tag === PROVIDER && p.type === ctx) {
      if (!p.inst) return p.props.value;
      p.inst.consumers.add(f);
      (f.deps ??= new Set()).add(p);
      return p.inst.value;
    }
  }
  return ctx._currentValue;
}

/* ------------------------------------------------------------------ suspense */

interface SuspenseState {
  thrown: Thenable | null;
  hidden: boolean;
  primaryShown: boolean;
  renderingFallback: boolean;
}

const newSuspenseState = (): SuspenseState => ({ thrown: null, hidden: false, primaryShown: false, renderingFallback: false });

function updateSuspense(f: Fiber, next: any): void {
  const state: SuspenseState = (f.inst ??= newSuspenseState());
  let primary = f.children.find((c) => c.key === '.0');
  const fallback = f.children.find((c) => c.key === '.1');
  if (state.thrown === null) {
    if (!primary) {
      primary = createFiber(OFFSCREEN, null, '.0', next.children, f, f.root);
      primary.flags |= PLACEMENT;
      primary.index = 0;
      f.children = fallback ? [primary, fallback] : [primary];
    }
    try {
      updateFiber(primary, next.children);
    } catch (e) {
      if (!isThenable(e)) throw e;
      wip = f;
      renderingFiber = null;
      suspend(f, e, null);
      updateSuspense(f, next);
      return;
    }
    if (primary.flags & PLACEMENT) {
      primary.flags &= ~PLACEMENT;
      place(primary);
    }
    state.primaryShown = true;
    if (fallback) {
      deleteFiber(fallback);
      f.children = [primary];
    }
    if (state.hidden) {
      state.hidden = false;
      const p = primary;
      setHidden(p, false);
      commitCallbacks.push(() => reconnect(p));
    }
    return;
  }
  // Suspended: show the fallback.
  state.thrown = null;
  if (primary && !state.primaryShown) {
    deleteFiber(primary);
    primary = undefined;
  }
  if (primary && !state.hidden) {
    state.hidden = true;
    const p = primary;
    setHidden(p, true);
    commitCallbacks.unshift(() => disconnect(p));
  }
  let fb = fallback;
  if (!fb) {
    fb = createFiber(FRAGMENT, FRAGMENT_TYPE, '.1', { children: next.fallback }, f, f.root);
    fb.flags |= PLACEMENT;
  }
  f.children = primary ? [primary, fb] : [fb];
  fb.index = f.children.length - 1;
  if (primary) primary.index = 0;
  state.renderingFallback = true;
  try {
    updateFiber(fb, { children: next.fallback });
  } finally {
    state.renderingFallback = false;
  }
  if (fb.flags & PLACEMENT) {
    fb.flags &= ~PLACEMENT;
    place(fb);
  }
}

function setHidden(f: Fiber, hidden: boolean): void {
  forEachHostNode(f, (n, owner) => {
    if (n.nodeType === 3) n.nodeValue = hidden ? '' : '' + owner.props;
    else if (n.style) {
      if (hidden) n.style.setProperty('display', 'none', 'important');
      else {
        const d = owner.props?.style?.display;
        n.style.removeProperty('display');
        if (d != null) n.style.display = d;
      }
    }
  });
  f.flags = hidden ? f.flags | HIDDEN : f.flags & ~HIDDEN;
}

/** Hidden subtrees run layout effect cleanups and detach refs, as React's Offscreen does. */
function disconnect(f: Fiber): void {
  if (f.hooks) {
    for (const h of f.hooks) {
      if (h?.k === EFFECT && (h.tag === LAYOUT || h.tag === INSERTION) && h.destroy) {
        const d = h.destroy;
        h.destroy = undefined;
        h.pending = true;
        d();
      }
    }
  }
  if (f.tag === HOST || f.tag === CLASS) detachRef(f);
  for (const c of f.children) disconnect(c);
}

function reconnect(f: Fiber): void {
  for (const c of f.children) reconnect(c);
  if (f.hooks) {
    for (const h of f.hooks) {
      if (h?.k === EFFECT && h.tag === LAYOUT && h.pending) {
        h.pending = false;
        const r = h.create();
        h.destroy = typeof r === 'function' ? (r as () => void) : undefined;
      }
    }
  }
  if (f.tag === HOST && f.props.ref) attachRef(f, f.props.ref, f.dom);
  if (f.tag === CLASS && f.props.ref) attachRef(f, f.props.ref, f.inst);
}

/* ------------------------------------------------------------------ class components */

function updateClass(f: Fiber, prev: any, next: any, dirty: boolean): void {
  const type = f.type;
  if (type.defaultProps) next = withDefaults(type.defaultProps, next, false);
  let inst = f.inst;
  const ctx = type.contextType ? readContext(f, type.contextType) : undefined;
  let shouldRender = true;
  if (!inst) {
    inst = new type(next, ctx);
    inst.props = next;
    inst.context = ctx;
    if (inst.state === undefined) inst.state = null;
    inst._fiber = f;
    inst._queue = [];
    inst._callbacks = [];
    f.inst = inst;
    if (typeof type.getDerivedStateFromProps === 'function') {
      const partial = type.getDerivedStateFromProps(next, inst.state);
      if (partial != null) inst.state = { ...inst.state, ...partial };
    }
    inst._prev = null;
  } else {
    const prevState = inst.state;
    let state = prevState;
    const force = (f.flags & FORCE) !== 0 || inst._force;
    for (const u of inst._queue as any[]) {
      const partial = typeof u === 'function' ? u.call(inst, state, next) : u;
      if (partial != null) state = { ...state, ...partial };
    }
    inst._queue = [];
    if (inst._error) {
      const err = inst._error.value;
      if (typeof type.getDerivedStateFromError === 'function') {
        const partial = type.getDerivedStateFromError(err);
        if (partial != null) state = { ...state, ...partial };
      }
      inst._caught = inst._error;
      inst._error = null;
    }
    if (typeof type.getDerivedStateFromProps === 'function') {
      const partial = type.getDerivedStateFromProps(next, state);
      if (partial != null) state = { ...state, ...partial };
    }
    if (!force && !inst._caught && typeof inst.shouldComponentUpdate === 'function') shouldRender = !!inst.shouldComponentUpdate(next, state, ctx);
    else if (!force && !inst._caught && type.prototype.isPureReactComponent) shouldRender = !shallowEqual(prev, next) || !shallowEqual(prevState, state);
    inst._prev = { props: inst.props, state: prevState };
    inst.props = next;
    inst.state = state;
    inst.context = ctx;
    inst._force = false;
    void dirty;
  }
  f.flags &= ~FORCE;
  f.flags |= COMMIT;
  if (!shouldRender) {
    inst._prev = null;
    return;
  }
  const caught = inst._caught;
  if (caught && typeof type.getDerivedStateFromError !== 'function') {
    // componentDidCatch only: render nothing until it updates state.
    reconcileChildren(f, null);
    return;
  }
  const prevRendering = renderingFiber;
  renderingFiber = null;
  inst._capturing = !!caught;
  const boundary = !caught && (typeof type.getDerivedStateFromError === 'function' || typeof inst.componentDidCatch === 'function');
  try {
    let out;
    try {
      out = inst.render();
    } finally {
      renderingFiber = prevRendering;
    }
    reconcileChildren(f, out);
  } catch (e) {
    inst._capturing = false;
    if (!boundary || isThenable(e)) throw e;
    wip = f;
    renderingFiber = prevRendering;
    inst._error = { value: e };
    f.flags |= FORCE;
    const mounting = inst._prev === null;
    updateClass(f, next, next, true);
    if (mounting) inst._prev = null;
    return;
  }
  inst._capturing = false;
}

export function enqueueClassUpdate(inst: any, partial: unknown, callback?: () => void, force = false): void {
  const f: Fiber | undefined = inst._fiber;
  if (!f) {
    if (!force && partial != null) inst.state = { ...inst.state, ...(typeof partial === 'function' ? partial(inst.state, inst.props) : partial) };
    return;
  }
  if (force) inst._force = true;
  else inst._queue.push(partial);
  if (callback) inst._callbacks.push(callback);
  scheduleFiber(f);
}

/* ------------------------------------------------------------------ commit */

function attachRef(f: Fiber, ref: any, value: unknown): void {
  if (typeof ref === 'function') {
    const c = ref(value);
    f.refCleanup = typeof c === 'function' ? c : null;
  } else if (ref && typeof ref === 'object') ref.current = value;
  f.ref = ref;
}

function detachRef(f: Fiber): void {
  const ref = f.ref;
  if (!ref) return;
  f.ref = null;
  if (typeof ref === 'function') {
    const c = f.refCleanup;
    f.refCleanup = null;
    if (c) c();
    else ref(null);
  } else if (typeof ref === 'object') ref.current = null;
}

let commitError: { value: unknown } | null = null;

function takeCommitError(): { value: unknown } | null {
  const e = commitError;
  commitError = null;
  return e;
}

function guard(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    if (!commitError) commitError = { value: e };
  }
}

function commitRoot(): void {
  committing = true;
  commitError = null;
  try {
    const dels = deletions;
    deletions = [];
    const list = orderCommitList(commitList);
    commitList = [];
    const callbacks = commitCallbacks;
    commitCallbacks = [];
    for (const d of dels) commitDeletion(d);
    for (const f of list) guard(() => commitMutation(f));
    for (const f of list) {
      f.flags &= ~(IN_LIST | COMMIT);
      if (f.flags & MOUNTED) guard(() => commitLayout(f));
    }
    for (const cb of callbacks) guard(cb);
    if (profiled.size) commitProfilers();
  } finally {
    committing = false;
  }
  const failure = takeCommitError();
  if (failure) throw failure.value;
}

function commitDeletion(d: Fiber): void {
  guard(() => unmountTree(d));
  forEachHostNode(d, (n) => n.parentNode?.removeChild(n));
}

function unmountTree(f: Fiber): void {
  f.flags &= ~MOUNTED;
  if (f.hooks) {
    for (const h of f.hooks) {
      if (h?.k !== EFFECT || !h.destroy) continue;
      const d = h.destroy;
      h.destroy = undefined;
      if (h.tag === PASSIVE) pendingPassiveUnmount.push(d);
      else guard(d);
    }
  }
  if (f.tag === HOST) guard(() => detachRef(f));
  else if (f.tag === CLASS && f.inst) {
    guard(() => detachRef(f));
    const inst = f.inst;
    if (inst._mounted && typeof inst.componentWillUnmount === 'function') guard(() => inst.componentWillUnmount());
    inst._fiber = null;
  } else if (f.tag === PROVIDER && f.inst) f.inst.consumers.clear();
  if (f.deps) {
    for (const p of f.deps) p.inst?.consumers.delete(f);
    f.deps = null;
  }
  for (const c of f.children) unmountTree(c);
  if (f.tag === PORTAL) for (const c of f.children) forEachHostNode(c, (n) => n.parentNode?.removeChild(n));
}

function commitMutation(f: Fiber): void {
  if (f.hooks) {
    for (const h of f.hooks as EffectHook[]) {
      if (h?.k !== EFFECT || !h.pending) continue;
      if (h.tag === INSERTION) {
        h.pending = false;
        if (h.destroy) {
          const d = h.destroy;
          h.destroy = undefined;
          d();
        }
        const r = h.create();
        h.destroy = typeof r === 'function' ? (r as () => void) : undefined;
      } else if (h.tag === LAYOUT && h.destroy) {
        const d = h.destroy;
        h.destroy = undefined;
        d();
      }
    }
  }
  if ((f.tag === HOST || f.tag === CLASS) && f.ref && f.ref !== f.props.ref) detachRef(f);
  if (f.tag === CLASS && f.inst?._prev && typeof f.inst.getSnapshotBeforeUpdate === 'function') {
    f.inst._snapshot = f.inst.getSnapshotBeforeUpdate(f.inst._prev.props, f.inst._prev.state);
  }
}

function commitLayout(f: Fiber): void {
  let passive = false;
  if (f.hooks) {
    for (const h of f.hooks as EffectHook[]) {
      if (h?.k !== EFFECT || !h.pending) continue;
      if (h.tag === LAYOUT) {
        h.pending = false;
        const r = h.create();
        h.destroy = typeof r === 'function' ? (r as () => void) : undefined;
      } else if (h.tag === PASSIVE) passive = true;
    }
    if (passive) pendingPassive.push(f);
    if (f.flags & STRICT && !(f.flags & STRICT_DONE)) {
      f.flags |= STRICT_DONE;
      strictMounts.push(f);
    }
  }
  if (f.tag === HOST) {
    if (f.props.ref && f.ref !== f.props.ref) attachRef(f, f.props.ref, f.dom);
  } else if (f.tag === CLASS) {
    const inst = f.inst;
    if (f.props.ref && f.ref !== f.props.ref) attachRef(f, f.props.ref, inst);
    if (!inst._mounted) {
      inst._mounted = true;
      if (typeof inst.componentDidMount === 'function') inst.componentDidMount();
    } else if (inst._prev && typeof inst.componentDidUpdate === 'function') {
      inst.componentDidUpdate(inst._prev.props, inst._prev.state, inst._snapshot);
    }
    inst._prev = null;
    inst._snapshot = undefined;
    if (inst._caught) {
      const caught = inst._caught;
      inst._caught = null;
      if (typeof inst.componentDidCatch === 'function') inst.componentDidCatch(caught.value, { componentStack: '' });
    }
    const cbs = inst._callbacks as (() => void)[];
    inst._callbacks = [];
    for (const cb of cbs) cb.call(inst);
  }
}

const STRICT_DONE = 1 << 13;

export function flushPassiveEffects(): boolean {
  if (flushingPassive) return false;
  if (!pendingPassive.length && !pendingPassiveUnmount.length && !strictMounts.length) return false;
  flushingPassive = true;
  commitError = null;
  const unmounts = pendingPassiveUnmount;
  pendingPassiveUnmount = [];
  const fibers = pendingPassive;
  pendingPassive = [];
  const strict = strictMounts;
  strictMounts = [];
  try {
    for (const fn of unmounts) guard(fn);
    for (const f of fibers) {
      if (!(f.flags & MOUNTED)) continue;
      for (const h of f.hooks as EffectHook[]) {
        if (h?.k === EFFECT && h.tag === PASSIVE && h.pending && h.destroy) {
          const d = h.destroy;
          h.destroy = undefined;
          guard(d);
        }
      }
    }
    for (const f of fibers) {
      if (!(f.flags & MOUNTED)) continue;
      for (const h of f.hooks as EffectHook[]) {
        if (h?.k === EFFECT && h.tag === PASSIVE && h.pending) {
          h.pending = false;
          guard(() => {
            const r = h.create();
            h.destroy = typeof r === 'function' ? (r as () => void) : undefined;
          });
        }
      }
    }
    for (const f of strict) if (f.flags & MOUNTED) guard(() => doubleInvokeEffects(f));
  } finally {
    flushingPassive = false;
  }
  const failure = takeCommitError();
  if (failure) throw failure.value;
  return true;
}

/** StrictMode in development: effects of a newly mounted component run, clean up, and run again. */
function doubleInvokeEffects(f: Fiber): void {
  const hooks = f.hooks as EffectHook[];
  for (const h of hooks) {
    if (h?.k === EFFECT && h.tag === LAYOUT && h.destroy) {
      const d = h.destroy;
      h.destroy = undefined;
      d();
    }
  }
  for (const h of hooks) {
    if (h?.k === EFFECT && h.tag === PASSIVE && h.destroy) {
      const d = h.destroy;
      h.destroy = undefined;
      d();
    }
  }
  for (const h of hooks) {
    if (h?.k === EFFECT && h.tag === LAYOUT) {
      const r = h.create();
      h.destroy = typeof r === 'function' ? (r as () => void) : undefined;
    }
  }
  for (const h of hooks) {
    if (h?.k === EFFECT && h.tag === PASSIVE) {
      const r = h.create();
      h.destroy = typeof r === 'function' ? (r as () => void) : undefined;
    }
  }
}

/* ------------------------------------------------------------------ roots */

export interface RootOptions {
  identifierPrefix?: string;
  onUncaughtError?: (error: unknown, info: unknown) => void;
  onCaughtError?: (error: unknown, info: unknown) => void;
  onRecoverableError?: (error: unknown, info: unknown) => void;
  unstable_strictMode?: boolean;
}

export function createRootFiber(container: any, options: RootOptions = {}, hydrating = false): Root {
  const root = {
    container,
    idPrefix: options.identifierPrefix ?? '',
    hydrating,
    strict: !!options.unstable_strictMode,
  } as Root;
  root.fiber = createFiber(ROOT, null, '', { children: null }, null, root);
  root.fiber.dom = container;
  listenToAll(container);
  return root;
}

export function updateRoot(root: Root, children: unknown, sync = false): void {
  const f = root.fiber;
  f.props = { children };
  markDirty(f);
  requestWork(sync || isSyncUpdate());
}

export function unmountRoot(root: Root): void {
  const f = root.fiber;
  f.props = { children: null };
  markDirty(f);
  flushSync();
  f.flags &= ~MOUNTED;
}

export function reportUncaught(error: unknown): void {
  const g = globalThis as any;
  if (typeof g.reportError === 'function') g.reportError(error);
  else console.error(error);
}

export { attachRef, detachRef, isThenable, CLASS, FUNCTION };
