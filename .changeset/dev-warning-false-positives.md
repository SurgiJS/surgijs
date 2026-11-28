---
"@surgijs/core": patch
---

Development builds no longer report a signal write inside a memo for writes in `onCleanup` when `Show`, `Switch` or a `For` row disposes, or for props and attributes that JSX sets on custom elements it creates inside `createMemo` or `useMemo`. Cleanups now run untracked, so a read in a cleanup no longer subscribes the computation that disposes. The `For` warning about keying by identity prints once per page instead of once per `For`.
