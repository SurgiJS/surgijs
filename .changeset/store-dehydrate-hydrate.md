---
"@surgijs/store": minor
---

Add `store.dehydrate()` and `store.hydrate()`: a server sends its loaded remotes to the browser, which counts them as fresh for `freshFor` milliseconds so mounting does not fetch them again.
