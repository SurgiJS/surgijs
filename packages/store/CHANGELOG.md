# @surgijs/store

## 0.5.0

### Minor Changes

- [#57](https://github.com/SurgiJS/surgijs/pull/57) [`9b064bf`](https://github.com/SurgiJS/surgijs/commit/9b064bf3c466d18f4da04710bace848f002ecf78) Thanks [@banzalik](https://github.com/banzalik)! - Add `store.dehydrate()` and `store.hydrate()`: a server sends its loaded remotes to the browser, which counts them as fresh for `freshFor` milliseconds so mounting does not fetch them again.

## 0.4.0

### Minor Changes

- [#40](https://github.com/SurgiJS/surgijs/pull/40) [`eb102fe`](https://github.com/SurgiJS/surgijs/commit/eb102fe4e1d799e11b4eed400704efd7e124e5af) Thanks [@banzalik](https://github.com/banzalik)! - Adds `fromStore` and `fromStatus` adapters for Vue (`@surgijs/store/vue`, refs), Svelte (`@surgijs/store/svelte`, store contract without importing `svelte`) and Angular (`@surgijs/store/angular`, signals that end with `DestroyRef`), alongside the existing React and SurgiJS entries.

- [#54](https://github.com/SurgiJS/surgijs/pull/54) [`69eb81e`](https://github.com/SurgiJS/surgijs/commit/69eb81e53a0b5497380ca386e3650671f4c596db) Thanks [@banzalik](https://github.com/banzalik)! - `@surgijs/store/react` exports `useStatus(store, key)`, the React counterpart of `fromStatus` in the Vue, Svelte, Angular and SurgiJS adapters. It returns the remote's `status()` and keeps the remote loaded while the component is mounted.

- [#52](https://github.com/SurgiJS/surgijs/pull/52) [`e841f09`](https://github.com/SurgiJS/surgijs/commit/e841f09a54e02d4be498cee18eabf3efd877a873) Thanks [@banzalik](https://github.com/banzalik)! - Vue `fromStore` and `fromStatus` throw outside an effect scope instead of leaving a subscription that never ends; `{ scope }` binds them to a scope created elsewhere, and `fromStore` takes `{ equals }` instead of a positional comparison function. The Angular adapter needs Angular 19 or newer (the peer range is `>=19.0.0`): earlier versions throw NG0600 when the store changes inside an `effect`.

### Patch Changes

- [#49](https://github.com/SurgiJS/surgijs/pull/49) [`24003d0`](https://github.com/SurgiJS/surgijs/commit/24003d07d685c7b2829f5aa44c10fefff44c95da) Thanks [@banzalik](https://github.com/banzalik)! - `store.subscribe` registers the subscription before it starts loading the remotes the selector reads. A load that changes state right away (status turns pending, a synchronous fetch settles) now reaches the new subscriber. Before, the Vue and Angular adapters started from the stale value: `fromStatus` showed `isPending: false` during the first load, and `fromStore` stayed `undefined` after a synchronous fetch.

## 0.3.0

### Minor Changes

- [#30](https://github.com/SurgiJS/surgijs/pull/30) [`7bb6dfd`](https://github.com/SurgiJS/surgijs/commit/7bb6dfd63df296e3961fe2be7834c6a2891ab88b) Thanks [@banzalik](https://github.com/banzalik)! - Changes from the withdrawn 1.0.0, 2.0.0 and 3.0.0 releases, which were published by mistake and are removed from npm.

  - `createStore({ retry, retryDelay, staleTime, gcTime, refetchOnFocus, refetchOnReconnect })` now applies to remotes that do not set the option; `remote()` used to pin `retry`, `retryDelay`, `refetchOnFocus` and `refetchOnReconnect` itself.
  - When `deps` change, the field resets to `placeholderData` / `undefined` and `status` is `pending` instead of showing the previous deps' data. `keepPreviousData: true` restores the old behavior. `status()` gains `dataDeps` and `isPreviousData`.
  - `remote({ debounce })` delays the fetch after a `deps` change.
  - `createRemote<State>()` gives `get` typed sync fields; `ctx.deps` has the type `deps` returns.
  - New `persist` (localStorage) and `syncLocation` (URL) helpers.
  - New `@surgijs/store/core` entry: `fromStore` and `fromStatus` return `@surgijs/core` signals.
  - Redux DevTools shows each store when the extension is installed, and jumping to a state writes it back.

## 0.2.0

### Minor Changes

- [#6](https://github.com/SurgiJS/surgijs/pull/6) [`967c285`](https://github.com/SurgiJS/surgijs/commit/967c285d99ab7b35717724165bc8ce23fc31f65c) Thanks [@banzalik](https://github.com/banzalik)! - Initial `@surgijs/store`: one-object store with `remote({ deps, fetch })` (fetch only when deps change), `fromResponse` / `RemoteError` (empty 200 vs 404 vs 200+error body), rich `status()` for UI, `gcTime` TTL, jotai-style `action` / `derived`, and React `useStore` snapshots.

## 0.1.0

### Minor Changes

- Initial release
