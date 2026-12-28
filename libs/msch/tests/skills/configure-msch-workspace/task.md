# configure-msch-workspace

The workspace `libs/core` turns on the oracle test rules, forbids `console` in its sources, allows the OpenTelemetry packages for its tests, sets a 20 MB install budget and runs its own tests with a cache that follows the lockfile.

## Check

The check writes the workspace's `vite.config.ts` into a small repository and reads it the way the root config does: [workspace-settings-skill.boundary.test.ts](../../../../msch-checks/src/check-repository-layout/workspace-settings-skill.boundary.test.ts). It passes for literal settings and `cache: lockedCache()`, and fails for rules held in a variable, a rule turned off, and hand-written cache inputs.
