# @surgijs/store

Reference for every export of `@surgijs/store`. Concepts, patterns and longer examples are in the [Store guide](../guide/store). The package does not depend on the SurgiJS runtime and has no required dependencies.

```bash
npm i @surgijs/store
```

| Entry point | Contents |
| --- | --- |
| `@surgijs/store` | Store, remotes, mutations, actions, derived values, persistence, URL sync, HTTP helpers |
| `@surgijs/store/core` | `fromStore`, `fromStatus` for `@surgijs/core` signals |
| `@surgijs/store/react` | `StoreProvider`, `useStore`, `useStatus` |
| `@surgijs/store/vue` | `fromStore`, `fromStatus` returning Vue refs |
| `@surgijs/store/svelte` | `fromStore`, `fromStatus` returning Svelte stores |
| `@surgijs/store/angular` | `fromStore`, `fromStatus` returning Angular signals |

## createStore

`createStore(definition, options?)` returns a [`Store`](#store-methods). Each key of `definition` is either a plain value (a sync field) or a `remote()` (a lazy, cached, server-backed field).

```ts
const store = createStore({ count: 0, user: remote({ deps: () => 1, fetch: loadUser }) }, { staleTime: 10_000 });
```

| Option | Default | Meaning |
| --- | --- | --- |
| `gcTime` | `300000` (5 min) | Time remote data stays in memory after its last subscriber leaves. `0` unloads at once, `Infinity` keeps it. |
| `staleTime` | `0` | Time successful data counts as fresh. Fresh data is not refetched on remount, focus or reconnect. |
| `retry` | `2` | Retries after the first failed attempt. `false` disables retries. |
| `retryDelay` | exponential, 1 s to 30 s | A number of milliseconds or `(attempt, error) => ms`. |
| `refetchOnFocus` | `true` | Refetch stale watched fields when the tab becomes visible. |
| `refetchOnReconnect` | `true` | Refetch stale watched fields when the browser goes online. |

An option set on `remote()` wins over the store option, which wins over the default.

## Store methods

| Method | Description |
| --- | --- |
| `get()` | The whole state. Remote fields hold their data, or `undefined` before the first load. |
| `get(selector)` | The result of `selector(state)`. |
| `set(key, value)` / `set(partial)` | Writes sync fields. Remote fields cannot be set; use `setData`. |
| `setData(key, value \| (prev) => next)` | Writes remote data without marking it fresh. Used for optimistic updates. |
| `subscribe(selector, listener, options?)` | Calls `listener(value, prev)` when the selected value changes. Returns an unsubscribe function. Reading a remote field in the selector keeps it loaded. |
| `status(key)` | A [`RemoteMeta`](#remotemeta) snapshot of a remote field. |
| `refetch(key)` | Reloads a remote field, with or without subscribers. Resolves with the data. |
| `prefetch(key)` | Alias of `refetch`, named for loading data before a route change. |
| `write(fn)` | Binds a writer `(get, set, ...args) => void` to the store and returns `(...args) => void`. |

`subscribe` options:

| Option | Default | Meaning |
| --- | --- | --- |
| `equals` | `deepEqual` | Equal values keep the previous reference and skip the listener. |
| `fireImmediately` | `false` | Calls the listener once with the current value. |

## remote

`remote(options)` declares a field loaded from outside the store. It loads when the first subscriber appears and again when `deps` change, not on every store write.

| Option | Default | Meaning |
| --- | --- | --- |
| `deps(get)` | required | Returns the value the data depends on. A deep change reloads the field. Reads of sync fields are tracked. |
| `fetch(get, ctx)` | required | Returns the data or a promise. `ctx` is `{ signal, deps, get, report }`. |
| `gcTime`, `staleTime`, `retry`, `retryDelay`, `refetchOnFocus`, `refetchOnReconnect` | store options | Per-field overrides of [`createStore` options](#createstore). |
| `placeholderData` | none | Data shown while the first request is pending. A value or a function. |
| `debounce` | `0` | Milliseconds to wait after a `deps` change before `fetch`. The first load is not delayed. |
| `keepPreviousData` | `false` | Keep the old data on screen while new `deps` load. Sets `isPreviousData`. |

`ctx.signal` is aborted when `deps` change or the field unloads. `ctx.report({ status, code })` attaches an HTTP status or an application code to `store.status(key)`.

`createRemote<State>()` returns a `remote` function that knows the sync fields of `State`, so `get.field` is typed and `ctx.deps` has the type `deps` returns. `isRemote(value)` tells a remote definition from a plain value.

### RemoteMeta

What `store.status(key)` returns.

| Field | Meaning |
| --- | --- |
| `data`, `error` | The last data and the last error. Data can remain after an error. |
| `status` | `'pending'`, `'success'`, `'empty'` or `'err'`. Priority: `err`, `pending`, `empty`, `success`. |
| `isPending` | First load: fetching, never settled successfully. |
| `isFetching` | A request is in flight, including a background refetch. |
| `isSuccess`, `isError`, `isEmpty` | The last settled state. An empty body (`null`, `[]`, `''`) is a success with `isEmpty`. |
| `isStale`, `isActive` | Past `staleTime`; at least one subscriber keeps the field alive. |
| `deps`, `dataDeps` | The current `deps` and the `deps` the data was fetched for. |
| `isPreviousData` | `keepPreviousData` is on and `data` belongs to older `deps`. |
| `source` | `'network'`, `'cache'`, `'optimistic'` or `undefined`. |
| `httpStatus`, `code` | Values from `report()` or a `RemoteError`. |
| `dataUpdatedAt`, `age` | Epoch ms of the last successful write; `Date.now() - dataUpdatedAt` or `null`. |
| `gcTime`, `staleTime` | The effective values for this field. |

## mutation

`mutation(fn)` wraps a server write with status tracking and helpers for optimistic updates.

```ts
const createUser = mutation(async (input: { name: string }, { getData, setData, signal, report, refetch }) => {
  const prev = getData('users');
  setData('users', [...(prev ?? []), { id: 'tmp', ...input }]);
  try {
    const user = await fromResponse(await fetch('/api/users', { method: 'POST', body: JSON.stringify(input), signal }), { report });
    await refetch('users');
    return user;
  } catch (error) {
    setData('users', prev);
    throw error;
  }
});

await createUser(store, { name: 'Ada' });
createUser.status(store).isPending;
```

| Member | Description |
| --- | --- |
| `mutation(store, input)` | Runs the write and returns its result. A newer call on the same store aborts `signal` of the older one and replaces its status. |
| `.bind(store)` | Returns `(input) => Promise`. |
| `.status(store)` | `MutationStatus`: `data`, `error`, `status` (`'idle' \| 'pending' \| 'success' \| 'err'`), `isIdle`, `isPending`, `isSuccess`, `isError`, `httpStatus`, `code`, `submittedAt`, `dataUpdatedAt`, `errorUpdatedAt`. |
| `.subscribe(store, listener)` | Calls `listener` when the status changes. Returns an unsubscribe function. |
| `.reset(store)` | Returns the status to `idle`. |

The function receives `(input, ctx)` with `ctx = { get, set, getData, setData, signal, report, refetch }`.

## Derived and action

`derived(fn, equals?)` is a cached selector. It recomputes only when the store state changes and keeps the previous reference when the result is equal (deep equality by default).

```ts
const total = derived((get) => get('items').reduce((sum, i) => sum + i.price, 0));
total(store); // number
total.bind(store)(); // the same, bound
```

`action(fn)` is a reusable writer `(get, set, ...args) => void`.

```ts
const addItem = action((get, set, item: Item) => set('items', [...get('items'), item]));
addItem(store, item);
addItem.bind(store)(item);
```

## persist

`persist(store, { name, keys, storage? })` restores the listed sync fields from storage now and saves them whenever one changes. Storage defaults to `localStorage`; missing, unavailable or malformed storage is ignored. Returns an unsubscribe function.

## syncLocation

`syncLocation(store, { path?, query?, history? })` binds `location.pathname` to a string field and `location.search` to a `Record<string, string>` field, both ways. `history: 'replace'` rewrites the current entry instead of pushing a new one. On the server it does nothing. Returns a function that removes the listeners. See [Routing](../guide/routing).

## HTTP helpers

`fromResponse(response, options?)` reads a `Response` into data or throws a `RemoteError`.

- a non-2xx status throws with `status` and `code`;
- an empty `200` or `204` body returns `options.empty` (default `null`) and counts as an empty success;
- a 2xx JSON body of the form `{ ok: false }`, `{ success: false }` or with a non-null `error` field throws; change this with `isErrorBody(body, response)`;
- `report` receives `{ status, code }` for the status display.

`RemoteError` extends `Error` with `code`, `status` and `body`. `isRemoteError(value)` is its type guard.

## Framework adapters

Every adapter exposes `fromStore(store, selector)` and `fromStatus(store, key)`, and each subscription keeps remote fields loaded until the framework's owner ends.

| Entry point | Returns | Ends with | Extra options |
| --- | --- | --- | --- |
| `@surgijs/store/core` | `Accessor<T>` | the current `@surgijs/core` owner | `equals` as third argument of `fromStore` |
| `@surgijs/store/vue` | `Readonly<ShallowRef<T>>` | the current effect scope | `{ scope, equals }` |
| `@surgijs/store/svelte` | a store with `subscribe` | each subscriber's unsubscribe | `equals` as third argument of `fromStore` |
| `@surgijs/store/angular` | `Signal<T>` (Angular 19+) | the injection context's `DestroyRef` | `{ destroyRef, equals }` |

### React

| Export | Description |
| --- | --- |
| `StoreProvider` | Provides a store to the tree: `<StoreProvider store={store}>`. |
| `useStore()` / `useStore(store)` | The whole state. Without an argument the store comes from `StoreProvider`; without a provider it throws. |
| `useStore(selector, equals?)` | The selected value; re-renders only when it changes. |
| `useStatus(key)` / `useStatus(store, key)` | `RemoteMeta` for a remote field. |

## Redux DevTools

When the Redux DevTools extension is installed, each store appears in it. `set`, `setData` and a settled fetch are actions, and jumping to a state writes the fields back without refetching. Nothing is imported or configured.
