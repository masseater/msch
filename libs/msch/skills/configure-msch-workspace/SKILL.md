---
name: configure-msch-workspace
description: Use when one workspace of a repository that uses @r_masseater/msch needs its own settings in its vite.config.ts, such as an extra lint rule for its files, files where plain functions may change things or throw, test rules for oracles, an allowed dependency that the stack otherwise bans, a fallow entry or ignore, an install size limit for publishing, a test or build task, or a pack setup for an npm library. Also use when loading the config fails because an msch setting is not written with literal values, names an unknown dependency set or turns a rule off, or when msch reports unlocked-task. Not for the root vite.config.ts.
---

# configure-msch-workspace

A workspace's `vite.config.ts` holds an `msch` block that `defineConfig` in the root config reads and merges into the repository's lint, dependency and fallow settings. The root config reads that block by parsing the file, without running it, so a mistake there makes the root `vite.config.ts` fail to load and every `vp` command in the repository stops with the workspace file's path.

## 前提

- <skill:@r_masseater/msch#set-up-msch-repository>
- [vite.d.ts](../../src/vite.d.ts)

## Setup

A published library workspace, `libs/kit/vite.config.ts`:

```ts
import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "20 MB" },
    lint: {
      overrides: [{ files: ["src/**/*.ts"], rules: { "eslint/no-console": "error" } }],
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  run: {
    tasks: {
      build: {
        command: "vp pack",
        dependsOn: [{ task: "build", from: "dependencies" }],
        cache: lockedCache(),
      },
    },
  },
});
```

The `msch` key type-checks when the `types` of the tsconfig that includes this file list `@r_masseater/msch/vite`, the export that declares `msch` on Vite's `UserConfig`.

## Core Patterns

### Write the msch block with literal values

Every value under `msch` is written in place: strings, numbers, `true`, arrays and object literals. A variable, an import, a spread or a function call there fails with `must be written with literal values, because the root vite.config.ts reads it without running this file`.

| Key                               | Value                                                                                                                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint.overrides`                  | `{ files, excludeFiles?, rules }`; paths are relative to the workspace, and msch prefixes them with its directory. A rule is `"error"`, `"deny"` or a list starting with one. |
| `lint.impure`                     | Files that leave `msch-lint/plain-function-is-pure`, as globs relative to the workspace keyed by the reason.                                                                  |
| `oracles`                         | Only `true`. Turns on the oracle test rules for `src/**` of this workspace.                                                                                                   |
| `devDependencies`, `dependencies` | Allowances keyed by the reason: `{ use?: ["instrumentation"], dependencies?: ["<package>"] }`.                                                                                |
| `fallow`                          | `entry`, `dynamicallyLoaded`, `ignorePatterns`, `ignoreDependencies`, `ignoreExports`, `allowImports`, relative to the workspace.                                             |
| `publish`                         | `{ installSize: "<number> B" \| "<number> kB" \| "<number> MB", anyOwner?: true }` for a workspace published to npm.                                                          |

### Name the files that cannot be pure

`msch-lint/plain-function-is-pure` is the only rule a workspace may leave, and only for whole files. Write the reason as the key and the globs as its value:

```ts
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    lint: {
      impure: {
        "the scene changes GPU objects within one frame": ["src/render/**/*.ts"],
      },
    },
  },
});
```

Two reasons hold: drawing code that changes GPU or 3D objects within one frame, and a port of code from upstream, which keeps its shape so that the two can be compared. Every other file is rewritten as the finding says. The scripts under `.github/shared-actions/` run without dependencies and are left out by msch itself.

An exception is reported as `impure-exception` when its reason is empty, when a glob matches no file, or when none of the files it matches breaks the rule.

### Allow a dependency the stack bans

msch bans the packages that replace its stack, such as `zod`, `express` or `jest`, in every `package.json`. An allowance names the reason as its key and lists the packages, either by a set msch defines (`instrumentation`, which holds `@opentelemetry/*`, `dd-trace` and `newrelic`, is the only one) or by name. It applies to this workspace only, and `devDependencies` allowances cover only that section.

```ts
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    devDependencies: {
      "the tests convert schemas that users write with zod": {
        dependencies: ["zod"],
      },
      "the test server exports its spans": { use: ["instrumentation"] },
    },
  },
});
```

A `use` entry that is not a set msch defines fails with the unknown name.

A package that one of our own packages, such as `@r_masseater/workers-otel`, lists in `peerDependencies` needs no allowance in a workspace that depends on that package. Importing such a peer is reported as `own-peer-import` until an allowance gives the reason. An allowance that no dependency of the workspace needs is reported as `unused-dependency-allowance`.

### Lock the cache of tasks that read dependencies

A `run.tasks` entry whose command starts with `vp test`, `vp pack` or `vp build` reads installed dependencies. Give it `cache: lockedCache()` from `@r_masseater/msch/locked-inputs`, extend it as `cache: { input: [...lockedCache().input, "!dist/**"] }`, or set `cache: false`. Hand-written inputs, or no `cache` at all, are reported as `unlocked-task`: such a task reruns after every lockfile change and misses a moved transitive dependency.

A workspace that defines its own `test` task tests itself: the root drops its Vitest project and `vp run ci` runs `<package name>#test`. `vp run test` at the root leaves such tests out, so run `vp run -r test` after a change. A workspace `verify` task becomes part of the root `verify`; it must not depend on `test`, because tests run only in CI. An entry of its `dependsOn` that the root `verify` already waits for, such as the `build` of a published package, is reported as `idle-verify`. An entry such as `{ task: "build", from: "dependencies" }` is reported as `empty-wait` when no workspace listed there with `workspace:` has that task.

### Pack a library from its exports

`library({ directory: import.meta.dirname })` makes a pack entry of every TypeScript source that `exports` or `bin` of the workspace's `package.json` points to, and returns the `pack` settings with msch's defaults: Node platform, `.mjs` output, source maps, declarations from tsrs and strict publint. When `sideEffects` in that `package.json` is `false` or a list of files, `library()` also marks every top-level initializer of the other files as pure, so that a bundler drops the exports an app does not use; list the files whose import must run something in `sideEffects`. Pass any other pack option next to `directory`: it is layered over the defaults key by key, so `outputOptions: { banner }` keeps the rest of `outputOptions`, lists are joined, and `dts: true` keeps the declarations from tsrs. `groups: [{ subpaths: ["./browser"], platform: "browser" }]` packs some subpaths with their own settings, layered the same way over those of the library, and puts a hash of the content in the names of shared chunks, so that the groups never overwrite each other in `dist`; `entry` adds entries that are not exports.

The build fails with `BrokenDeclarations` when a built `.d.ts` file has a type error, such as a name of a type that a dependency does not export. Callers would get `any` there without a warning. Annotate the export with a type that callers can name, such as `ReturnType<typeof f>` of an exported function.

### Compare screenshots in browser tests

`browserTest({ width, height })` from `@r_masseater/msch/browser-test` returns the `test` settings for Vitest browser tests in headless Chromium with the given viewport, and fonts and comparison that make `toMatchScreenshot` give the same pixels on every machine. Spread it into the workspace config: `defineConfig({ ...browserTest({ width: 1280, height: 800 }) })`. Add `playwright`, `@vitest/browser-playwright` and `dejavu-fonts-ttf` to the workspace's devDependencies.

## Common Mistakes

- **Building settings in code.** `const rules = { ... }; msch: { lint: { overrides: [{ files, rules }] } }` fails to load with `literal values`. Write the object in place.
- **Turning a rule off for some files.** `rules: { "eslint/no-console": "off" }` or `["warn"]` fails with the workspace file in the message, and so does `lint.ignorePatterns`. Fix what the rule reports, in code. Only `msch-lint/plain-function-is-pure` has an exception, `lint.impure`.
- **`oracles: false`.** Only `true` is accepted; leave the key out to keep the oracle rules off.
- **Paths from the repository root.** `files: ["libs/kit/src/**"]` becomes `libs/kit/libs/kit/src/**` and matches nothing. Write paths from the workspace. A pattern that matches nothing is reported as `unmatched-files`.
- **A root key in a workspace.** `fallow`, `textlint`, `skills`, `msch.usage` and the other keys that only the root config reads are reported as `misplaced-setting`.
- **A `vite.config.ts` with nothing in it.** `defineConfig({})` in a private workspace is reported as `empty-config`; delete the file.
- **A `vitest.config.ts`.** It is reported as `vitest-config`. Write the `test` key in `vite.config.ts`, and several projects as `test.projects`.
- **A task without a locked cache.** `test: "vp test run"` or `cache: { input: ["src/**"] }` is reported as `unlocked-task`; use `lockedCache()`.

## Completion

Run any `vp` command, such as `vp run verify`, from the repository root: it loads the root config and with it every workspace block. Then run `vp exec msch` and confirm no finding names this workspace's `vite.config.ts`.
