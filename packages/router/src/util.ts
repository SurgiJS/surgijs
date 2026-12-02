/**
 * Structural equality for router state. Instances of classes (route records, `Date`, errors) compare by
 * identity, which also keeps the walk out of the route graph, whose records point at each other.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const proto = Object.getPrototypeOf(a);
  if (Array.isArray(b) || (proto !== Object.prototype && proto !== null) || Object.getPrototypeOf(b) !== proto) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  for (const k of keys) if (!Object.hasOwn(y, k) || !deepEqual(x[k], y[k])) return false;
  return true;
}

export const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  v != null && typeof (v as { then?: unknown }).then === 'function';

/**
 * Runs a generator that yields values to wait for. A yielded value that is not a promise is
 * passed straight back, so a pipeline whose steps are all synchronous finishes synchronously.
 * `onWait` runs once, before the first wait.
 */
export function drive<T>(gen: Generator<unknown, T, any>, onWait?: () => void): T | Promise<T> {
  let waited = false;
  const loop = (step: IteratorResult<unknown, T>): T | Promise<T> => {
    while (!step.done) {
      const value = step.value;
      if (isThenable(value)) {
        if (!waited) {
          waited = true;
          onWait?.();
        }
        return Promise.resolve(value).then(
          (v) => loop(gen.next(v)),
          (e) => loop(gen.throw(e)),
        );
      }
      step = gen.next(value);
    }
    return step.value;
  };
  return loop(gen.next());
}
