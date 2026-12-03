---
"@surgijs/compiler": minor
---

Add `target: 'react'`. It compiles JSX to `jsx` / `jsxs` calls from `<moduleName>/jsx-runtime` (`react` by default) and creates host elements built only from literals once, at module load. With `templates: true`, static host subtrees inside host elements become `staticElement` templates for `@surgijs/compat`. The Vite and esbuild plugins accept both options.
