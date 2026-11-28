---
"@surgijs/compiler": patch
---

`const [{ count }, dispatch] = useReducer(...)` and the same pattern on `useState` or `createSignal` stop the build with an error that names the file and line. The first element is a getter, so destructuring it bound `undefined` without a message.
