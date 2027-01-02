---
name: configure-msch-workspace
description: Use when one workspace of a repository that uses @r_masseater/msch needs its own settings in its vite.config.ts, such as the test rules for oracles, an install size limit for publishing, a test or build task, or a pack setup for an npm library. Also use when loading the config fails because a preset is not written with literal values, or when msch reports unlocked-task. Not for the root vite.config.ts, which also holds the lint rules of one workspace.
---

# configure-msch-workspace

A workspace chooses presets of msch under the `presets` key of its `vite.config.ts`. The root config reads them by parsing the file, without running it, so a mistake there makes the root `vite.config.ts` fail to load and every `vp` command in the repository stops with the workspace file's path.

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
  presets: {
    oracles: true,
    "published-library": { installSize: "20 MB" },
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

The `presets` key type-checks when the `types` of the tsconfig that includes this file list `@r_masseater/msch/vite`, the export that declares the names of these presets.

## Core Patterns

### Write the presets with literal values

Every value under `presets` is written in place: strings, numbers, `true`, arrays and object literals. A variable, an import, a spread or a function call there fails with `must be written with literal values, because the root vite.config.ts reads it without running this file`.

| Preset              | Value                                                                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `oracles`           | Only `true`. Turns on the oracle test rules for `src/**` of this workspace.                                                                                                                                                                |
| `published-library` | `{ installSize: "<number> B" \| "<number> kB" \| "<number> MB" }` for a workspace published to npm. `installSize` also takes `{ total, perEntry?, entries? }`, where `entries` names subpaths of `exports` and `perEntry` limits the rest. |
| `any-owner`         | Only `true`. For a package that works for any owner, so its code names no owner.                                                                                                                                                           |

A lint rule for the files of one workspace goes in a `local/` preset of the root `vite.config.ts`, which <skill:@r_masseater/msch#set-up-msch-repository> shows, with `files` that start with the directory of the workspace.

### Leave out what the stack bans

msch bans the packages that replace its stack, such as `zod`, `express` or `jest`, in every `package.json`, and no setting allows one. The message of the finding names what to use instead, such as `@alchemy.run/cloudflare-runtime` for `miniflare`. Move the code there and remove the package.

A package that one of our own packages, such as `@r_masseater/workers-otel`, lists in `peerDependencies` may be listed in a workspace that depends on that package. Importing it there is reported as `own-peer-import`: use what our own package exports.

### Let fallow find what a workspace uses

No setting of a workspace adds an entry or an exclusion to fallow. It knows a file through what names it: a static import, `new URL(path, import.meta.url)`, `import.meta.resolve`, `bin` and `exports` of `package.json`, or the config of the tool that loads the file. msch adds the scripts that plugins and skills start, the `main` of every Alchemy resource, and the config files of Alchemy, Better Auth, drizzle-kit and Remotion.

A dependency counts as used when code imports or resolves it, when a script in `package.json` or a command in `run.tasks` runs one of its binaries, or when a copy in an `upstream/` directory imports it. The command may also be a string in `vite.config.ts` that the task takes from a constant.

These uses count for the workspace that declares the dependency, and for no other:

- A shell code block in a Markdown file under `skills/` starts a file of the package by its path from the plugin, such as `node "${CLAUDE_PLUGIN_ROOT}/node_modules/<package>/src/cli.mjs"`. A path that does not start at the plugin, and a path in prose, count for nothing.
- A file of a Claude Code mod imports the copy of the package in the `vendor/` directory next to the module that `hooks/hooks.json` lists, such as `./vendor/shell-quote.js`, or `./vendor/_scope/name.js` for `@scope/name`. A copy that no file of the mod imports counts for nothing.
- `fallow-similar-code` stands beside a `fallow` of the same version, and a script passes `similar-code` to it or a task runs `fallow similar-code`. fallow looks the package up by name only then.

### Lock the cache of tasks that read dependencies

A `run.tasks` entry whose command starts with `vp test`, `vp pack` or `vp build` reads installed dependencies. Give it `cache: lockedCache()` from `@r_masseater/msch/locked-inputs`, extend it as `cache: { input: [...lockedCache().input, "!dist/**"] }`, or set `cache: false`. Hand-written inputs, or no `cache` at all, are reported as `unlocked-task`: such a task reruns after every lockfile change and misses a moved transitive dependency.

A workspace that defines its own `test` task tests itself: the root drops its Vitest project and `vp run ci` runs `<package name>#test`. `vp run test` at the root leaves such tests out, so run `vp run -r test` after a change. A workspace `verify` task becomes part of the root `verify`; it must not depend on `test`, because tests run only in CI. An entry of its `dependsOn` that the root `verify` already waits for, such as the `build` of a published package, is reported as `idle-verify`. An entry such as `{ task: "build", from: "dependencies" }` is reported as `empty-wait` when no workspace listed there with `workspace:` has that task.

A private workspace with a `Cargo.toml` and no TypeScript source needs no task for its tests: msch adds a `cargo-test` task at the root that runs `cargo nextest run` for it, and `vp run ci` runs that task. Write a `cargo-test` task in the workspace only when its tests need other flags; it takes the place of the one of msch.

### Pack a library from its exports

`library({ directory: import.meta.dirname })` makes a pack entry of every TypeScript source that `exports` or `bin` of the workspace's `package.json` points to, and returns the `pack` settings with msch's defaults: Node platform, `.mjs` output, source maps, declarations from tsrs and strict publint. When `sideEffects` in that `package.json` is `false` or a list of files, `library()` also marks every top-level initializer of the other files as pure, so that a bundler drops the exports an app does not use; list the files whose import must run something in `sideEffects`. Pass any other pack option next to `directory`: it is layered over the defaults key by key, so `outputOptions: { banner }` keeps the rest of `outputOptions`, lists are joined, and `dts: true` keeps the declarations from tsrs. `groups: [{ subpaths: ["./browser"], platform: "browser" }]` packs some subpaths with their own settings, layered the same way over those of the library, and puts a hash of the content in the names of shared chunks, so that the groups never overwrite each other in `dist`; `entry` adds entries that are not exports.

The build fails with `BrokenDeclarations` when a built `.d.ts` file has a type error, such as a name of a type that a dependency does not export, or when an entry exports a name whose type is `any`. Callers would get `any` there without a warning. Annotate the export with a type that callers can name, such as `ReturnType<typeof f>` of an exported function.

### Compare screenshots in browser tests

`browserTest({ width, height })` from `@r_masseater/msch/browser-test` returns the `test` settings for Vitest browser tests in headless Chromium with the given viewport, and fonts and comparison that make `toMatchScreenshot` give the same pixels on every machine. Spread it into the workspace config: `defineConfig({ ...browserTest({ width: 1280, height: 800 }) })`. Add `playwright`, `@vitest/browser-playwright` and `dejavu-fonts-ttf` to the workspace's devDependencies.

## Common Mistakes

- **Building settings in code.** `const size = "20 MB"; presets: { "published-library": { installSize: size } }` fails to load with `literal values`. Write the value in place.
- **Turning a rule off for some files.** No key of a workspace changes a lint rule. Fix what the rule reports, in code.
- **`oracles: false`.** Only `true` is accepted; leave the key out to keep the oracle rules off.
- **Writing the `msch` key.** msch reads no `msch` key. Each setting under it is reported as `removed-setting` with what takes its place.
- **A root key in a workspace.** `fallow`, `textlint`, `skills`, the preset `usage-report`, a `local/` preset and the other keys that only the root config reads are reported as `misplaced-setting`.
- **A `vite.config.ts` with nothing in it.** `defineConfig({})` in a private workspace is reported as `empty-config`; delete the file.
- **A `vitest.config.ts`.** It is reported as `vitest-config`. Write the `test` key in `vite.config.ts`, and several projects as `test.projects`.
- **A task without a locked cache.** `test: "vp test run"` or `cache: { input: ["src/**"] }` is reported as `unlocked-task`; use `lockedCache()`.

## Completion

Run any `vp` command, such as `vp run verify`, from the repository root: it loads the root config and with it the presets of every workspace. Then run `vp exec msch` and confirm no finding names this workspace's `vite.config.ts`.
