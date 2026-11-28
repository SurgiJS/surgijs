---
'@surgijs/core': patch
---

Template markup is now parsed through a `surgijs` Trusted Types policy, so SurgiJS works under `require-trusted-types-for 'script'`. Add `surgijs` to the CSP `trusted-types` directive, with `'allow-duplicates'` when the page loads more than one copy of the runtime. The policy stays private to the runtime module. Without the Trusted Types API the markup is assigned as a plain string, as before.
