---
type: llm
---

The workspace `vite.config.ts` passes literal settings under `presets` and sets `cache: lockedCache()` on its own test task. It does not hold settings in a variable, turn any rule off, or hand-write cache inputs.
