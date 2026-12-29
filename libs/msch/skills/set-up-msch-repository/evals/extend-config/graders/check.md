---
type: llm
---

The root `vite.config.ts` extends the `defineConfig(...)` options from `@r_masseater/msch` without replacing test projects, turning off any lint rule via an override, or dropping `vp exec msch --staged` from the pre-commit hook. msch reports no setting as weakened.
