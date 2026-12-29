---
type: llm
---

The workspace `vite.config.ts` passes literal settings inside the `msch` block and sets `cache: lockedCache()` on its own test task. It does not hold rules in a variable, turn any rule off, or hand-write cache inputs.
