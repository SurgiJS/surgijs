---
"@surgijs/astro": patch
---

A component that reads `window` or `document` in its own code fails the Astro server render with its own error. Only a view compiled for the DOM, as a precompiled package such as `@surgijs/ui` ships it, renders as its host alone with a warning.
