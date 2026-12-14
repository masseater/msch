---
name: msch-workspace-settings
description: >
  Use when one workspace of a repository that uses @r_masseater/msch needs its own lint override,
  ignore pattern, test-only dependency, install size limit, extra verify step, or a test or build
  task: the msch block and run.tasks of that workspace's vite.config.ts. Also use when msch reports
  that such a setting is not literal, names an unknown set, or reports unlocked-task.
---

# msch-workspace-settings

Vite+ ignores the `lint` section of a workspace's `vite.config.ts`. A setting that applies to one workspace goes in the `msch` block of that workspace's `vite.config.ts`. msch reads the block of each workspace without running the file, so every value in the block is a literal.

## 前提

- <skill:@r_masseater/msch#msch-repository-config>

## The msch block

```ts
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    publish: { installSize: "16.5 MB" },
    lint: {
      overrides: [{ files: ["src/db/**"], rules: { "msch-lint/db-writes-in-writers": "error" } }],
    },
    devDependencies: {
      "Workers spans are tested by running the Worker in Miniflare": {
        dependencies: ["miniflare"],
      },
    },
  },
  run: { tasks: { verify: { command: [], dependsOn: ["build"] } } },
});
```

| Key                   | Holds                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `oracles`             | `true` to opt this workspace into `@r_masseater/msch/oracle-rules` and the `msch` oracle structural/AST checks. Un-opted-in workspaces are unaffected; `false` or non-literal values fail msch                                                                                                                                                                                       |
| `lint.overrides`      | Oxlint overrides that only add rules. A rule set to `"off"`, `"allow"` or `"warn"`, or any other key such as `ignorePatterns`, fails msch, so every `vp` command fails until it is removed                                                                                                                                                                                           |
| `devDependencies`     | Each key states why the workspace needs the packages. `dependencies` lists them, `use: ["instrumentation"]` adds the packages that record telemetry                                                                                                                                                                                                                                  |
| `dependencies`        | The same for packages the workspace ships at run time in `dependencies`, `peerDependencies` or `optionalDependencies`, for a banned package with no other way to do the job                                                                                                                                                                                                          |
| `fallow`              | fallow settings that only this workspace needs: `entry`, `dynamicallyLoaded`, `ignorePatterns` and the `file` of `ignoreExports` relative to the workspace, `ignoreDependencies`, and `allowImports`, the boundary zones this workspace may import from, which becomes a `boundaries` rule whose `from` is this workspace. `repositoryConfig` adds them to the root `fallow` section |
| `publish.installSize` | The largest install size a published package may reach                                                                                                                                                                                                                                                                                                                               |
| `publish.anyOwner`    | `true` for a package that must work for any owner. msch then reports the repository owner's name inside it                                                                                                                                                                                                                                                                           |

The root `vite.config.ts` may hold `msch.devDependencies` and `msch.dependencies` too. They allow packages in the root `package.json`, as the workspace `.`.

## Oracle tests

Set `msch: { oracles: true }` in a workspace's `vite.config.ts` to enforce `@r_masseater/msch/oracle-rules` and the `msch` oracle checks on `<workspace>/src/**`.

- **Allowed file kinds only**: every script under `<workspace>/src/` must be one of:
  1. Production module (`<name>.ts` / `.tsx`, plus `<name>.server.ts` / `.tsx` only when the workspace depends on a `plover` package such as `@r_masseater/plover`)
  2. Pure oracle test (`<name>.test.ts` / `.tsx`): `msch-oracle/no-boundary-in-oracle-test` rejects concrete runtime boundary value imports and boundary globals/member chains even inside `driver`; only in-memory abstract services (such as `HttpClient.make` from `effect/http` or `RepositoryFiles` from `@r_masseater/repo-kit/repository-files`) are allowed.
  3. Boundary test (`<name>.boundary.test.ts` / `.tsx`): `msch-oracle/require-boundary-witness` requires every `test` / `it` to reach a concrete runtime boundary from the same shared list; abstract service tags alone do not count.
  4. Pure value fixture (`<name>.test.fixture.ts`, pure value constants and types only, when needed)
     Helper files such as `*.test.support.*`, `*.spec.*`, non-`LICENSE`-backed scripts inside `fixtures/`, and internal production modules reachable only from tests are rejected. A script that only tests load by URL, such as an AudioWorklet, goes in `<name>.test.worklet.ts`, and the setup that tests running under `claude-code/testing` share goes in `<name>.test.kit.ts`, because that runner takes no setup files. A Vitest test gets its setup through `test.setupFiles`.
- **No prose law comments**: `ban-comments` applies unchanged to oracle and type tests. Do not write prose `/** ... */` law block comments; express laws only in the `law: { statement, authority, limits }` object passed to `oracleProperty`.
- **Type-level assertions without suppressions**: check positive and negative type contracts with top-level `expectTypeOf` / `assertType` calls, never with type-suppression comments.

## Test and build tasks

Set `cache` to `LOCKED` on every task that runs `vp test`, `vp pack` or `vp build`.

```ts
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      test: { command: "vp test run", cache: LOCKED },
      build: { command: "vp pack", cache: LOCKED },
    },
  },
});
```

Vite Task does not hash the files in pnpm's virtual store.
With the default inputs, such a task notices a moved dependency of a dependency only because it reads the lockfiles.
It therefore reruns after every lockfile change, in every workspace.

msch reads the lockfile and lists every package each workspace can load.
The list covers the workspace's own dependencies, the dependencies of the workspaces it links, and everything they depend on.
It writes the list to `node_modules/.cache/msch/locked-inputs.lock` in that workspace, and writes it again when the lockfile changes.
`LOCKED` takes that file as an input and stops tracking the lockfiles, so the task reruns only when a package in the list changes.
A task that needs more inputs spreads `LOCKED.input` into its own list.
The `unlocked-task` check reports a test or build task whose inputs are written by hand.

## Pack configuration

Write the entry points once, in `package.json`.
`exports` and `bin` point at the TypeScript sources, and `pack: await library({ directory: import.meta.dirname })` from `@r_masseater/msch/library` turns them into the tsdown entries and writes `publishConfig.exports` and `publishConfig.bin` from the build output.
Do not write `entry` or `publishConfig` by hand; a hand-written list drifts from `exports`.
Options other than `directory` pass through to tsdown.
`groups` gives a set of subpaths, such as `["./workers-tracing/*"]`, its own pack with its own settings, for an entry that needs another platform or other bundling.

## Rust addon tasks

A workspace that ships a napi addon from `native/core` and `native/node` spreads `await addonTasks({ directory: import.meta.dirname, crate })` from `@r_masseater/msch/addon-tasks` into `run.tasks`.
It declares `cargo` (fmt and clippy), `cargo-test`, `native` and `build` from the crate name; `release: true` runs the crate tests in release.
Write `test: ADDON_TEST` as a literal key beside it, because the root reads the file without running it to find the tests that `ci` runs.
A workspace whose tests load another workspace's addon depends on `{ task: "native", from: ["dependencies", "devDependencies"] }`.

## Rules

Write values, not imports or function calls.

Write `run.tasks.verify` in the workspace's own `vite.config.ts`.
The root verify reads the file without running it, so a verify task built by code elsewhere never runs.
A workspace's `verify` does not reach `test`, `cargo-test` or a command that runs `vp test` or `cargo test`, and the `tested-verify` check reports one that does.
Put Rust tests in a `cargo-test` task written in the workspace's `vite.config.ts`.
The root `ci` task runs the workspace's `test` and `cargo-test` in CI, while `verify` runs in the pre-push hook.

Pass repository-wide settings such as the allowed comments to `repositoryConfig` in the root `vite.config.ts`.

This skill describes [`src/vite.d.ts`](../../src/vite.d.ts), [`src/build-workspace-settings`](../../src/build-workspace-settings), [`src/locked-inputs.ts`](../../src/locked-inputs.ts), [`src/define-library`](../../src/define-library) and [`src/workspace`](../../src/workspace/index.ts).
