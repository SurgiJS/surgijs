---
"@surgijs/core": minor
"@surgijs/compiler": minor
---

Add `createSelector(source)`. It returns `is(key)`, which is `source() === key`, with subscribers per key: when `source` changes, only the readers of the previous and the next key re-run, so a selection in a list of `n` rows updates two rows instead of `n`. The compiler passes a getter given to `createSelector` without reading it.
