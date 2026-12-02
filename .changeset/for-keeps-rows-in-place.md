---
"@surgijs/core": patch
---

`<For>` reuses the rows whose keys kept their position or sit at the end of the list without a map lookup, so swapping, removing or appending rows does less work. A list that replaces every row of its parent clears the parent in one write.
