---
"@surgijs/compiler": patch
---

`const { user } = useContext(Ctx)` and the same pattern on `useMemo` or `createMemo` stop the build with an error that names the file and line. These calls return a getter, so destructuring it bound `undefined` without a message.
