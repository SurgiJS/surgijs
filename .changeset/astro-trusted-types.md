---
"@surgijs/astro": patch
---

`client:only` islands parse slot HTML through a `surgijs-astro` Trusted Types policy, so they work under `require-trusted-types-for 'script'`. Add `surgijs-astro` to the CSP `trusted-types` directive next to `surgijs`.
