---
"@surgijs/store": minor
---

Vue `fromStore` and `fromStatus` throw outside an effect scope instead of leaving a subscription that never ends; `{ scope }` binds them to a scope created elsewhere, and `fromStore` takes `{ equals }` instead of a positional comparison function. The Angular adapter needs Angular 19 or newer (the peer range is `>=19.0.0`): earlier versions throw NG0600 when the store changes inside an `effect`.
