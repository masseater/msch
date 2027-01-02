---
name: fix-msch-findings
description: Use when working in a repository that depends on @r_masseater/msch and a check fails, such as vp exec msch, vp run verify, the pre-push or pre-commit hook, or a commit message check, or before calling a change in such a repository done. Covers running the checks, reading a finding, and fixing it in the code instead of silencing it, including the comment rules that ban explaining comments and rule-disabling directives and the @hime5 concept tags every module-scope constant needs. Not for writing the root or workspace vite.config.ts.
---

# fix-msch-findings

msch holds a repository's conventions as checks, so its findings are the rule list: each message says why the code is wrong and what to change. A finding is fixed where it points. Nothing is turned off: a comment, override or side config that silences a check is itself a finding.

## Setup

Run every check from the repository root:

```sh
vp run verify
```

Each check is a task of its own, so one check runs alone with `vp run <task>`:

| Task                                 | What it checks                                                 |
| ------------------------------------ | -------------------------------------------------------------- |
| `fmt`                                | Formatting                                                     |
| `check`                              | Lint and types                                                 |
| `msch`                               | The repository conventions, also run by `vp exec msch`         |
| `history`                            | Versions and migrations against `main`, also in `vp exec msch` |
| `hime5`                              | One tag for every concept                                      |
| `y8`, `textlint`                     | Markdown and Japanese prose                                    |
| `wism`, `treelint`, `fallow`         | Structure and imports, declared dependencies, and dead code    |
| `fu4`, `h56m`, `commitlint`          | GitHub Actions, secrets, and commit messages                   |
| `bannedFiles`                        | Files of tools and languages that msch replaced                |
| `attw`, `compat`, `tree-shaking`     | The types, the installation and the size of published builds   |
| `audit`, `deprecations`, `published` | Dependencies and versions on npm                               |

Each finding shows its rule, its message, and the file, line and column it points at. A task exits non-zero when it found anything.

A task that passed is replayed until something it read changes. A raised `version` in the `package.json` of a workspace is no such change for `check` and `fmt`, because they do not judge by it: their commands carry `MSCH_WORKSPACE_MANIFESTS`, a hash of the workspaces' `package.json` files without their versions. They run again when the install holds the package from npm in the same version, or when the root config brings its own `jsPlugins`, which may read a version. When one of them fails with "The package.json of a workspace changed after this task was planned", the file was edited during the run: run the task again.

`vp exec msch audit` reports what changed outside the repository since the last commit: a patch or an override whose exit condition is met (`met-exit`), an upstream release that no verdict covers (`undecided-upstream`), a link to another repository or package that leads nowhere (`stale-reference`), a version that never reached npm (`unpublished-version`), an action with a known vulnerability, a commit that its repository does not hold, or a ref that names both a branch and a tag (`action-advisory`, which asks GitHub with `GH_TOKEN`), and an input that every caller of an action or workflow of the same repository passes alike (`same-input`). Name several checkouts, as in `vp exec msch audit . ../other`, to find a `defineConfig` setting that all of them share (`same-option`). It runs in the daily task and never in `verify`, because a passing commit can fail it a day later.

The same checks run inside other commands, so a failure there is fixed the same way:

| Where it ran    | Command                                                                               |
| --------------- | ------------------------------------------------------------------------------------- |
| pre-commit hook | `vp staged`, then `vp exec msch --staged`, which scans the staged changes for secrets |
| commit-msg hook | `vp exec msch --commit-msg <file>`; `--message "<text>"` lints text                   |
| pre-push hook   | `vp exec msch --pre-push`, then `vp exec msch verify verify`                          |

## Core Patterns

### Let the lint rules fix what they can

Run `vp check --fix` before changing code by hand. The lint rules rewrite the findings that have one safe fix, and leave the others as they are.

The Markdown, workflow, concept and structure linters do the same when the task gets the flag: `vp run y8 --fix`, `vp run fu4 --fix`, `vp run hime5 --fix` and `vp run wism --fix`. A finding that `--fix` can correct says so at the end of its message. The task takes the other subcommands of its linter too, as in `vp run hime5 report`.

### Fix the finding the message describes

Read the rule name and the whole message, change the file it names, and run the task that reported it again. When the message offers several fixes, pick the one that holds for the code, not the shortest. When a check reports something it should not, the check is wrong, and the fix belongs in msch, not in the repository.

### Commit what msch writes

Some findings say that msch already wrote the fix, and are gone on the next run once the result is committed:

- `release-age-gap`: `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` left out a package that msch's Renovate preset raises as soon as it is published. msch adds the entry after the ones there and keeps the other lines and comments; run `vp fmt` for the quotes.
- `readme-skills`: the skills table in the README of a plugin did not match its `SKILL.md` files.

### Say it with names instead of comments

msch reads the comments of these files:

- code in JavaScript, TypeScript, Rust, C#, C, C++, Objective-C and shader languages
- shell and PowerShell scripts, Git hooks, and scripts whose hashbang names a shell, Node.js, Bun, Deno or PowerShell
- HTML, Vue, Svelte, Astro and XML, where a comment is `<!-- -->`, and CSS
- YAML, TOML, SQL and Dockerfiles

A comment in any other file, such as JSONC or a Makefile, passes because nothing reads it, not because it is allowed. In the files above, every comment is reported as `comment` except these forms:

- `/** @hime5 <concept-id> */` above a module-scope constant that holds a value, or above a type that no value derives, in TypeScript
- `/** @internal */` and `/** @stability experimental */` or `/** @stability unstable */` above an export
- a hashbang on the first line
- `# v<version>` after a `uses:` pinned to a commit in `.github/**/*.yml`
- `# exit: <condition>` on an entry of `overrides`, `patchedDependencies` or `packageExtensions` in `pnpm-workspace.yaml`, and of `[patch]` in `Cargo.toml`
- `--> statement-breakpoint`, which drizzle-kit writes between the statements of a migration, in SQL
- the two lines that pnpm writes around its block in `.cargo/config.toml`

The tags share one JSDoc block, one per line. The block has no description. Move what a comment explained into a name, and the reason for a change into the commit message:

```ts
// how long a request may wait
const TIMEOUT_MS = 5_000;
```

becomes

```ts
/** @hime5 acme.request.timeout-ms */
const REQUEST_TIMEOUT_MS = 5_000;
```

No setting adds a form to the list. Move a comment that a tool reads into the config of the tool, such as `// @vitest-environment` into the `environment` of a Vitest project, and text that a program reads into a data file next to the code.

### Give every concept one tag

The `hime5` task runs the concept check over the whole repository. A module-scope constant that holds a value, and a type that no value derives, carries `/** @hime5 <concept-id> */`; the id is defined once in the repository, usually `<package>.<module>.<name>`. A type derived with `typeof` or from a library type carries no tag, and hime5 reports one that does. Functions declared as arrow functions or with `Effect.fn` hold no concept value and need no tag.

### Take shared settings from msch

`shared-tsconfig` reports a root `tsconfig.json`, or a file of the repository that another tsconfig extends, whose `extends` do not lead to `@r_masseater/msch/tsconfig`, directly or through another file. Extend it and delete the options it holds. `inherited-compiler-option` reports each option that repeats the value of a config the file extends, including a config in an installed package. Keep an option whose value differs.

When the root `vite.config.ts` does not load and the message starts with `プリセットから設定を組み立てられない`, a line in it contradicts or repeats what a preset of msch sets. The message numbers each of them and gives the key, both values, who asked for them and the line to delete or to write. `unreadable-config` carries the same message when `vp exec msch` runs alone.

A file that `bannedFiles` reports has no exception. Move what is still needed to where the reason in the message says, and delete the file.

### Patch effect, and key patches by a range

The lint bans a name in `Effect.fn`, and effect as released records a span only for a named one. `unpatched-effect` reports a repository that calls `Effect.fn` without a name and has no `effect` entry in `patchedDependencies` of `pnpm-workspace.yaml`. It asks the installed effect whether it records such a span, so it stops reporting by itself once a release of effect does. Copy `patches/effect.patch` from the repository of `@r_masseater/msch` and list it:

```yaml
patchedDependencies:
  "effect@^4.2.2": patches/effect.patch # exit: npm:effect@>=4.3.0
```

`exact-patch-key` reports a key that holds one version. When the package moves to another version, pnpm stops with `ERR_PNPM_UNUSED_PATCH` and a Renovate pull request gets no lockfile. Write a range up to the next major version, such as `"alchemy@>=2.0.0-beta.88 <3"`.

### Recover from the failure you expect

`msch-lint/selective-error-recovery` reads the error type of an Effect and reports a recovery that drops several failures without a trace, such as `Effect.option`, `Effect.orElseSucceed`, `Effect.ignore`, or an `Effect.catch` whose handler does not read the error. A `PlatformError` counts as several failures, one for each reason.

```ts
const settings = pipe(
  fs.readFileString(path),
  Effect.orElseSucceed(() => "{}"),
);
```

also answers `{}` when the file may not be read. Name the failure that means something, and let the others fail:

```ts
const settings = pipe(
  fs.readFileString(path),
  Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("{}")),
);
```

Use `Effect.catchTag` or `Effect.catchTags` for errors of the repository. Work that must go on whatever fails keeps the failure: `Effect.ignore({ log: "Warn" })`, or `Effect.tapError` before the recovery. A finalizer may drop its failures, because nobody can handle them there.

The decision rule `stack/no-silent-fallback` asks the same about failures that a type does not separate, such as a rejected promise or a failed decode that becomes an empty list. It is about data that was saved, written in a file or received: decode a manifest, settings or a cache so that a mismatch fails or is logged, and answer only a missing one with the empty value. Narrowing what a caller handed over, such as the input of a hook or a tool call, to the fields that the code knows is no fallback. Name the parameter after what it holds, because the model tells the two apart by the names.

### Let a plain function only compute

`msch-lint/plain-function-is-pure` reads the types of every function at the top of a module, except in tests. A function whose type you decide either only computes or returns an Effect, a Stream or a Layer. Each message names what the function does instead:

| The function                                                           | Fix                                                                                                        |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| throws or catches                                                      | `Effect.fn` that fails with a `Schema.TaggedError`; `Effect.try` for an exception of other code            |
| returns no value or a `Promise`                                        | `Effect.fn`; `Effect.tryPromise` for the promise of other code                                             |
| returns `null` or `undefined` for a missing value                      | An `Option`                                                                                                |
| touches `document`, `window` or the like, or writes to `globalThis`    | `Effect.fn`                                                                                                |
| changes a `let`, a `Map`, a `Set`, an array or an object of the module | A `Ref` or a `Cache` inside a `Context.Service`                                                            |
| calls `Effect.run*` or `ManagedRuntime.make`                           | Return the Effect, and run it where a package decides the type or in the statement that starts the program |
| tests an `unknown` value with a type predicate                         | `Schema.is`, or `Predicate.compose` and the other functions of `Predicate`                                 |

A helper that reports as it goes, such as `check(node, report): void`, becomes a function that returns the list of what it found, and the caller reports it.

A function whose type a package or the language decides, such as a Vite hook, a lint rule, an event listener or the handler of a Worker, may do all of this. Say so with the type on the variable:

```ts
export const onLoad: EventListener = () => {
  document.title = "ready";
};
```

An entry of a package that callers await is a composition, not a function of its own: `export const load = flow(loadAll, Effect.provide(layer), Effect.runPromise)`.

A component of React or Effect UI, a function whose name starts with a capital letter, may return `null`.

Drawing code may return no value. The rule tells it by types: everything the function changes, and everything whose commands it calls, is declared by three, effect-three, WebGPU, WebGL or Canvas.

```ts
import type { Mesh } from "three";

export const turn = (mesh: Mesh, angle: number): void => {
  mesh.rotation.y = angle;
};
```

An object inside a type of your own, such as `car.body.mesh`, counts as the object it is. A function that also changes state of its own, calls a function it was given, adds a listener or touches the rest of the page is reported: split the drawing off, and write the rest with `Effect.fn`. Throwing, returning `null` and running an Effect are reported in drawing code too.

No setting and no comment turns the rule off. Code ported from upstream keeps its shape in an `upstream/` directory, which msch does not check.

### Write a function that returns `Effect.gen` with `Effect.fn`

`msch-lint/effect-gen-in-fn` reports a function that only returns `Effect.gen(...)`, with or without `.pipe(...)` after it, because it records no span. `vp check --fix` rewrites it:

```ts
import { Effect, FileSystem } from "effect";
import type { PlatformError } from "effect";

export const sizeOf = (
  file: string,
): Effect.Effect<number, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return (yield* fs.readFileString(file)).length;
  });
```

becomes

```ts
import { Effect, FileSystem } from "effect";
import type { PlatformError } from "effect";

export const sizeOf = Effect.fn(function* sizeOf(
  file: string,
): Effect.fn.Return<number, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  return (yield* fs.readFileString(file)).length;
});
```

The steps of `.pipe(...)` move to the further arguments of `Effect.fn`, and `Effect.withSpan("name")` goes, because the span takes the name of the function. Use `Effect.fnUntraced` where a span of its own says nothing, such as a helper that runs for every file.

The rule leaves these to you:

- A declaration that the module calls above its definition. Move the definition up.
- An overloaded function or a method. Write the overloads as the type of the variable.
- A step that reads a parameter. `Effect.fn` passes the parameters to each step after the Effect: `(effect, file) => Effect.mapError(effect, () => Failed.make({ file }))`.
- `Effect.withSpan` with attributes. Write them with `Effect.annotateCurrentSpan` in the generator.
- A function that calls itself and whose generator has no name. Name the generator differently from the function and annotate its return with `Effect.fn.Return<A, E, R>`.
- A return type under another name than `Effect.Effect`. Write `Effect.fn.Return<A, E, R>`.

A function that returns such a function needs a return type of its own after the rewrite.

### Keep the types you know

`msch-lint/no-type-erasure` reports a value of a known type that an annotation turns into `unknown`, `object` or a dictionary, a value passed to a function that reads its fields by name through such a parameter, and an alias of `unknown`. Write the type the value has, derive it from its Schema, or leave the annotation out. `unknown` stays right for a value that nobody has read yet, and for a parameter that a Schema decodes. Tests are not checked, because they write raw inputs on purpose.

### Keep one current form

`stack/no-legacy-support` reports code that still accepts, converts or exports an older form of data or an API. Move the stored data and the callers to the current form, and delete the code for the old one. A format that somebody else owns and still sends is no older form.

This rule and `stack/no-silent-fallback` ask a language model, which can be wrong. When the message does not hold for the code, report it instead of bending the code.

### Build Rust as every repository does

A repository with crates holds msch's standard lint tables, `[profile.dev]` and `[profile.release]` in its root `Cargo.toml`, and msch reports a missing, different or added key as `rust-settings`. Each crate inherits them with `workspace = true` as the only key of `[lints]`. Overrides for dependencies, such as `[profile.dev.package."*"]`, stay free as long as `Cargo.lock` holds the package they name.

The table turns on every Clippy lint of `pedantic` and `nursery` except the ones it sets to `allow`. `missing_errors_doc` and `missing_panics_doc` are off because they ask for a doc comment, which msch does not accept in Rust. `suboptimal_flops` is off because it asks for `mul_add`, which calls a slow function of the C library and changes the result on the x86-64 that Rust targets by default.

On Linux, Rust is linked with mold, which msch installs as `node_modules/.bin/ld.mold`. The root `.cargo/config.toml` is committed, so drop it from `.gitignore`, and holds these tables next to the block that `pnpm install` writes. msch reports a missing or different line as `rust-settings`.

```toml
[env.COMPILER_PATH]
value = "node_modules/.bin"
relative = true

[target.'cfg(target_os = "linux")']
rustflags = ["-Clink-arg=-fuse-ld=mold"]
```

`repeated-crate-version` reports an external crate whose version more than one `Cargo.toml` of the Cargo workspace writes. Write the version once under `[workspace.dependencies]` of the root `Cargo.toml`, and take it in each crate with `workspace = true`; features stay in the crate that needs them.

The `cargo` task runs Clippy through `msch task clippy` with `CARGO_BUILD_WARNINGS=deny`, which fails on every warning of rustc and Clippy. Cargo only prints its own warnings, such as an unused manifest key, so the task reads them and fails on them too. It leaves out the report on code of dependencies that a later Rust will reject.

`rust-allocator` reports a crate that builds a program or a `cdylib` without a `#[global_allocator]`. Use mimalloc, with the feature `local_dynamic_tls` in a `cdylib`. `cargo-test-command` reports a task that runs `cargo test`; run `cargo nextest run --no-tests=pass`, which msch installs, with the same package flags.

`rust-lint-attribute` reports `#[allow(...)]`, `#![allow(...)]`, `#[expect(...)]` and `#![expect(...)]`, also inside `cfg_attr` and in the body of a macro. Delete the attribute, run `vp run cargo`, and change the code that rustc or Clippy reports. The only accepted form is `#[expect(unsafe_code, reason = "...")]` on one item, for code such as FFI that Rust lets you write only with `unsafe`; `#![expect(unsafe_code)]` on a whole file and an `expect` without a reason or with another lint still fail. Files that `.gitattributes` marks `linguist-generated` or `linguist-vendored`, and the code under `generated/`, `fixtures/`, `upstream/` and `patches/crates/` are not read. The standard lint table leaves out `clippy::allow_attributes`, whose advice to write `expect` would fail here.

`crate-tag-version` reports a crate of msch's scope whose Git tag in a `Cargo.toml`, such as `tag = "vpa-lintframe-v0.11.0"`, names another version than the npm package of the same name in `pnpm-workspace.yaml`. Raise the older of the two, then run `cargo update --workspace` for a raised tag or `vp install` for a raised package.

### Let `msch ci` fill in the inputs of shared actions

`actionlint/action` and `actionlint/workflow-call` report a call that leaves out an input or a secret which the pinned commit of the action or the workflow requires. For the shared actions that msch's workflows call, run `vp exec msch ci`: it writes each secret, and each input whose value the other calls of that commit agree on. Give the inputs that stay reported the value the job needs, and delete an input that is reported as not defined.

### Keep an entry to what runs

msch reads the `exports` of each `package.json` and reports every name of an entry that callers do not need, types and names of other packages as `public-entry-name` and values as `public-entry-value`. Names from a private workspace count as the package's own, because the package bundles that workspace. Functions, Effects, Layers and the default export, which tools read, stay. The values of a package whose entries export nothing that runs, such as a package of shared constants, stay too. A type stays only when no function call can carry it, which msch reads from the declaration: a Worker RPC contract that extends `Rpc.WorkerEntrypointBranded`, or an interface that a `declare module` block in the package, such as one in its tests, adds members to.

Stop exporting any other type, and derive it where it is used:

```ts
import type { SomeOptions, SomeResult } from "acme";
```

becomes

```ts
import type { some } from "acme";

type SomeOptions = Parameters<typeof some>[0];
type SomeResult = ReturnType<typeof some>;
```

A derived type needs no `@hime5` tag. For a generic function, give the type arguments: `Parameters<typeof some<Item>>[0]`. When a caller writes a value of the type before it calls anything, export a function that takes the value and returns it, so the parameter types the value.

Keep a constant, a Schema, an error class or any other value inside the package, and export a function that does the work the caller did with it: one that decodes, matches the error or builds the object.

### Give every public export a type

`vp pack` of a package that `library()` configures reads the declarations it built and stops when they have a type error, or when an entry exports a name whose type is `any`. Both mean that callers get no type check, often because the declaration could not name a type of the source. Annotate the export with a type that its callers can name, such as `ReturnType` of an exported function, or export the function that builds the value, and build again.

### Keep an index file to re-exports

`msch-lint/re-export-only-entries` reports an `index.ts`, or an `index` file of another script extension, that holds anything but `export { name } from "./file.ts"`. An import, a declaration, a default export of a value and a call each count, and the finding points at the first of them. Move them into a file of the same directory named after what it does, and leave in the index the names that other modules use:

```ts
export { parse } from "./parse.ts";
export type { Parsed } from "./parse.ts";
```

Move the tests along, and change `src/parse/index.ts#parse` in the `owns` of an oracle to `src/parse/parse.ts#parse`.

### Put each file where its users are

`vp run wism` follows who imports what. These rules ask for a move, and each message names the directory to move to:

| Rule                       | Fix                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `module-lca`               | Move the whole module into the only module that uses it.                                                         |
| `symbol-lca`               | Move the declaration into the only directory that uses it.                                                       |
| `colocated-test`           | Move the test to the directory that holds everything it imports.                                                 |
| `cohesive-exports`         | Give each group of declarations that no file uses together a file of its own.                                    |
| `crowded-module`           | Group the files of a module that holds more than 20 of them into modules inside it, each with an `index.ts`.     |
| `no-ancestor-entry-import` | Import the file that declares the name, not the entry of a module around the importing file.                     |
| `entry-reexport-only`      | Leave in a `mod.rs` only the names that it passes on. For TypeScript, `re-export-only-entries` reports the same. |

After a move, run `vp run wism` again: what the moved file alone used may have to follow it.

Files import across directories through a `#` alias of `package.json`, and `import/no-relative-parent-imports` reports `../`. The rule is off in the directory of a Claude Code mod, the one that holds a module listed under `modules` in `hooks/hooks.json`. Claude Code loads the files of a mod by relative path only and refuses an alias there, so split a crowded mod into directories that import each other by parent relative paths:

```ts
import { trim } from "../output/index.js";
```

### Keep only agent plugins in `plugins/`

`plugin-layout` reports a file or directory under the root `plugins/` that is no agent plugin. Each `plugins/<name>/` is a pnpm workspace with a `.claude-plugin/plugin.json` that names the plugin, and holds at least one component that Claude Code loads, such as a skill, `hooks/hooks.json`, a command, an agent or an MCP server. Code that plugins share belongs in `libs/`.

### Keep code in the workspace groups

Every workspace lives under `apps/`, `libs/`, `tools/`, `infra/` or `plugins/`, and every code file lives in one of them. The repository root holds only settings, such as `vite.config.ts`, and documents.

- `workspace-placement` reports a workspace elsewhere. Move it to the group of its kind: what is deployed or started to `apps/`, what other workspaces import to `libs/`, commands and scripts of the repository to `tools/`, cloud resources to `infra/`, and agent plugins to `plugins/`. Then change the paths that name it and the `packages` of `pnpm-workspace.yaml`.
- `workspace-name` reports a workspace whose package or directory is called `core` or ends in `-core`. Rename both after what the workspace does, or move its code into the workspace that uses it. Then change the dependencies and imports that name it.
- `root-code` reports a code file outside the groups, told by its extension, once for each top-level file or directory. Generated, vendored and hidden files, declarations and `*.config.*` files at the root pass. Move the code into a workspace that uses it, or make it a workspace of its own.

### Keep only settings that change something

msch reads every `vite.config.ts` and reports what has no effect there:

| Rule                            | Fix                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `empty-setting`, `empty-config` | Remove the empty key, or delete the `vite.config.ts` of a private workspace that holds no setting.                       |
| `misplaced-setting`             | Move the key to the root or to a workspace, whichever reads it.                                                          |
| `unmatched-files`               | Correct or remove the `files` pattern of an override that matches no file.                                               |
| `removed-setting`               | Write what the message names under `presets`, or delete the setting and fix what it let through.                         |
| `config-export`                 | Export the call of `defineConfig` from `@r_masseater/msch` itself, with every change inside its argument.                |
| `idle-verify`                   | Remove from a workspace `verify` what the root `verify` already waits for, such as the `build` of a published package.   |
| `empty-wait`                    | Point `from` at the section that lists the workspace whose task must run first, or remove the entry.                     |
| `packaged-skill`                | Remove the skill from `skills`, and allow the one in the installed package under `permissions` in `pnpm-workspace.yaml`. |
| `vitest-config`                 | Move the settings of `vitest.config.*` to the `test` key of `vite.config.ts`, and delete the file.                       |
| `inline-plugin`                 | Move a plugin with hooks out of `vite.config.ts` into a module with a test.                                              |
| `own-peer-import`               | Import the replacement the message names, or use what our own package exports instead of the banned peer.                |

## Common Mistakes

- **A directive that turns a check off.** `// oxlint-disable-next-line`, `// eslint-disable`, `// @ts-expect-error`, `# noqa`, `# shellcheck disable=` and similar comments are reported as `suppression`. Rewrite the code so the check passes.
- **A rule turned off in config.** A lint rule set to `"off"` or `"warn"`, or a rule of fallow turned off, keeps the root `vite.config.ts` from loading. Fix the code the rule reports.
- **A side config file.** Adding `.oxlintrc.json`, `eslint.config.js`, `.textlintrc` or `knip.json` to tune a check is reported by `bannedFiles`; delete it.
- **A version raised by hand.** A changed `version` of a released package is reported as `hand-set-version`; restore it, because the release pull request raises versions.
- **Stopping at `vp check`.** `vp check` covers formatting, lint and types only; the other checks run in `vp run verify`.

## Completion

`vp run verify` passes. If a finding remains that the code cannot satisfy, report the finding and its message instead of silencing it.
