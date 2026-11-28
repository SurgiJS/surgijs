import { getCurrentScope, onScopeDispose, shallowRef, type EffectScope, type ShallowRef } from 'vue';
import { deepEqual } from './equal';
import type { RemoteData, RemoteKeys, RemoteMeta } from './remote';
import type { Equals, Selector, Store } from './store';

export interface StoreRefOptions<T> {
  /** Defaults to structural `deepEqual`. Equal values keep the ref's current value. */
  equals?: Equals<T>;
  /**
   * Ends the subscription when it stops. Defaults to the active effect scope, so the call must
   * run in a component's setup or `effectScope().run()` unless this is passed.
   */
  scope?: EffectScope;
}

/**
 * Bind a store selector to a Vue ref. The ref updates when the selected value changes
 * (deep equality). The subscription ends with the effect scope (a component's setup,
 * `effectScope()`), which also lets its remotes unload. Outside a scope the call throws
 * unless `scope` is passed, because nothing would ever end the subscription.
 *
 * ```ts
 * const city = fromStore(store, (s) => s.city);
 * // template: {{ city?.name }}
 * ```
 */
export function fromStore<D extends Record<string, unknown>, T>(
  store: Store<D>,
  selector: Selector<D, T>,
  options: StoreRefOptions<T> = {},
): Readonly<ShallowRef<T>> {
  const scope = ownerScope(options.scope);
  const equals = (options.equals ?? deepEqual) as Equals<T>;
  const value = shallowRef<T>(store.get(selector));
  if (!scope.active) return value;
  const stop = store.subscribe(
    selector,
    (next) => {
      value.value = next;
    },
    { equals },
  );
  endWith(scope, stop);
  return value;
}

/** `store.status(key)` as a Vue ref: `isPending`, `isError`, `isPreviousData`, … */
export function fromStatus<D extends Record<string, unknown>, K extends RemoteKeys<D>>(
  store: Store<D>,
  key: K,
  options: Pick<StoreRefOptions<unknown>, 'scope'> = {},
): Readonly<ShallowRef<RemoteMeta<RemoteData<D, K>>>> {
  const scope = ownerScope(options.scope);
  const read = () => store.status(key);
  const value = shallowRef(read());
  if (!scope.active) return value;
  const stop = store.subscribe(
    read,
    (next) => {
      value.value = next;
    },
    { equals: () => false },
  );
  endWith(scope, stop);
  return value;
}

function ownerScope(scope: EffectScope | undefined): EffectScope {
  const owner = scope ?? getCurrentScope();
  if (!owner) {
    throw new Error('fromStore and fromStatus need an active effect scope (component setup or effectScope().run) or a `scope` option');
  }
  return owner;
}

function endWith(scope: EffectScope, stop: () => void): void {
  if (!scope.active) {
    stop();
    return;
  }
  scope.run(() => onScopeDispose(stop));
}
