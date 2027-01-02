---
name: set-up-msch-repository
description: Use when adding @r_masseater/msch to a repository, or when changing the root vite.config.ts of a repository that already uses it, such as adding a verify command, a git hook command, a lint rule, a textlint proper noun, a remote task cache or a Vitest project. Covers defineConfig from @r_masseater/msch, which key carries each change and how it merges with what msch builds. Not for a single workspace's vite.config.ts, and not for fixing findings that msch reports in code.
---

# set-up-msch-repository

The root `vite.config.ts` of a repository that uses msch exports what `defineConfig` from `@r_masseater/msch` returns. The object passed to it holds only what the repository adds; msch builds the rest from its presets and the repository, and stops with a message when the two contradict each other. Every change goes inside the call.

## Setup

Install msch at the root. It needs Node.js 26.13.1 or later and Vite+. The packages next to it are the ones that msch runs or reads from the repository itself: the Effect rules of the lint, fallow with its type-aware analysis, and the Node.js types that the `tsconfig.json` of msch names.

```sh
vp add -D @r_masseater/msch @effect/tsgo fallow fallow-type-aware @types/node
```

msch installs the linters and vpa tools it runs and turns them on. The repository does not list them in a `package.json`. The one exception is a linter that the repository writes its own rules for, such as `@r_masseater/y8`.

Write the root `vite.config.ts`:

```ts
import { defineConfig } from "@r_masseater/msch";

export default defineConfig();
```

Take the compiler options from msch in the root `tsconfig.json`. Its `types` also declare the keys of msch and its tools in `vite.config.ts`:

```json
{
  "extends": "@r_masseater/msch/tsconfig",
  "include": ["*.ts"]
}
```

Write only what differs under `compilerOptions`, such as `jsx` in a repository with `.tsx` files and the `plugins` entry of `@effect/language-service`, which `extends` replaces as a whole. The `tsconfig.json` of a workspace extends the root one.

Let `msch --prepare` run after every install. It patches Oxlint, tsrs and an installed TypeScript with the Effect rules and installs the skills and tools msch lists. Approve the skills of msch in `pnpm-workspace.yaml`:

```json
{
  "scripts": {
    "prepare": "vp config && msch --prepare"
  }
}
```

```yaml
permissions:
  "@r_masseater/msch":
    skills: true
```

The `package.json` above is the root one; `scripts` holds only lifecycle scripts such as `prepare`, and every other command is a task. Then run `vp install` and `vp run verify`.

## Core Patterns

### Write each change under the key of its tool

msch composes the config from presets. A preset is one agreement with one reason, and every preset that holds in a repository is on without being named. The config of the repository adds to them: lists are joined, and a value that differs from the one of a preset, or that repeats it, stops the config from loading with a message that names both sides. The settings of a linter (`y8`, `fu4`, `wism`, `h56m`, `hime5`) become a layer on top of the settings of msch, as `extends` does, so `ignores` and a rule set to `"off"` are written there.

Lint rules and plugins, and the settings of textlint, need a reason. Write them in a preset of the repository, named `local/<name>`, with `definePreset` from `@r_masseater/msch`.

| Key                                  | What to write                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `run.tasks`                          | Tasks of the repository. `verify` depends on each one.                                                |
| `run.cache.remote.url`               | Shares the task cache at this URL; msch ends it with the GitHub repository name.                      |
| `gitHooks`                           | Commands to add to a hook. One that runs a command of msch takes its place.                           |
| `presets["local/<name>"]`            | A preset with `reason` and `parts`: `lint` with `overrides`, `rules` and `jsPlugins`, and `textlint`. |
| `presets["usage-report"]`            | `{ endpoint }` of the usage meter.                                                                    |
| `textlint` in a `local/` preset      | Rules and sources of the Japanese checks. Proper nouns go in `filters.allowlist.allow`.               |
| `lint.ignorePatterns`                | Files that the lint leaves out.                                                                       |
| `y8`, `fu4`, `wism`, `h56m`, `hime5` | Rules, `overrides` and `ignores` of these linters.                                                    |
| `dependencies`, `skills`             | Command-line tools and agent skills that `msch --prepare` installs.                                   |
| `test.projects`                      | Vitest projects that belong to no workspace. They run after the workspace projects.                   |

`files` of a lint override contain `**` or a `/`, and only names, `*`, `**` and `{a,b}`.

msch hands out the skill `effect-ts` of `Effect-TS/skills`, and fallow runs with `production: true`, which leaves tests out when it looks for dead code. `msch --prepare` links the skills into `.agents/skills`, so keep `.agents/skills/*` in `.gitignore`.

An example that adds a verify command, wraps a hook command, turns on a rule, shares the cache and installs a skill:

```ts
import { defineConfig, definePreset } from "@r_masseater/msch";

export default defineConfig({
  run: {
    tasks: { "db-check": { command: "vp run -r db:check" } },
    cache: { remote: { url: "https://cache.example.com/projects" } },
  },
  gitHooks: { "pre-commit": ["GOMEMLIMIT=4GiB vp staged"] },
  presets: {
    "local/writers-only": definePreset({
      reason: "only the writer files change the database",
      parts: {
        lint: {
          overrides: [
            {
              files: ["apps/web/src/**/*.ts"],
              excludeFiles: ["apps/web/src/**/*-writer.server.ts"],
              rules: { "msch-lint/db-writes-in-writers": "error" },
            },
          ],
        },
      },
    }),
  },
  test: {
    projects: [{ test: { name: "actions", root: ".github/actions", include: ["*/*.test.ts"] } }],
  },
  skills: {
    "cloudflare/skills": {
      commit: "a1a43d22585ad23bc4e51dc45dd70be030315939",
      root: "skills",
      skills: ["cloudflare"],
    },
  },
});
```

A hook command counts as running a command of msch when it ends with it, or when it runs a task that depends on its task. Here `GOMEMLIMIT=4GiB vp staged` replaces `vp staged`, and `vp exec msch --staged` stays.

msch puts each test project in a Vitest group of its own (`sequence.groupOrder`), so the projects run one after another instead of competing for the CPU.

`defineConfig` builds one Vitest project per workspace that has no `test` task of its own. A lint rule for one workspace goes in a `local/` preset with `files` that start with its directory. The other workspace settings belong in that workspace's `vite.config.ts`; read <skill:@r_masseater/msch#configure-msch-workspace> for it.

## Common Mistakes

Unless a rule is named, each of these stops the root `vite.config.ts` from loading. The message gives the key, both values and who asked for them.

- **Exporting a config without `defineConfig` of msch.** The `defineConfig` of `vite-plus` builds nothing of msch, and a config that spreads or wraps what the one of msch returns may have lost its checks. Both are reported as `config-export`. Export the call itself and write every change inside it.
- **Turning a rule off or down.** A rule set to `"off"` or `"warn"` in `lint`, other options of a rule that msch turns on, and a rule that msch leaves off on purpose turned on are refused, also inside a `local/` preset. Fix what the rule reports instead.
- **Repeating a value of msch.** An entry of `dependencies` or `skills`, or a rule, that equals what msch hands out is refused as a line that changes nothing, and another `commit` or `version` of it as a contradiction. Remove it.
- **Writing `except` in a preset.** Only msch settles two presets that contradict each other. Write the rule for the files it holds for, and change a preset in msch when it is wrong.
- **Leaving code out of fallow.** `entry`, `dynamicallyLoaded`, `framework`, `overrides`, every `ignore` key, `usedClassMembers`, `production` and any other key that changes what fallow checks is refused with its fix, and so is a rule of fallow that msch turns on or leaves off. <skill:@r_masseater/msch#configure-msch-workspace> names what makes fallow find a file or a dependency.
- **Copying the compiler options.** A root `tsconfig.json`, or a file that the tsconfig of a workspace extends, whose `extends` do not lead to `@r_masseater/msch/tsconfig` is reported as `shared-tsconfig`, and an option that repeats the value it inherits as `inherited-compiler-option`.
- **Editing a task of msch.** Another `command` or `cache` for `verify`, `test`, `msch` or another task of msch is refused, and so is making `verify` depend on `test`, because tests run in CI through `ci`. Add work as another task.
- **Keeping a side config.** `.oxlintrc.json`, `eslint.config.*`, `.textlintrc`, `.markdownlint*`, `knip.json` and the files of other tools that msch replaced are reported by the `bannedFiles` task. Delete them; every check setting comes from `vite.config.ts`.
- **Using a package msch applies.** Listing `@r_masseater/vpa` or another package msch applies in a `package.json`, importing it, or running the command of a linter by hand is reported as `applied-package`. Remove the use; msch applies it.
- **Leaving `msch --prepare` out of the `prepare` script.** The lint then stops at the unknown plugin `effecttsgo`, and `missing-prepare` names the script. Running `effect-tsgo patch` by hand as well is reported as `effect-patch-command`.
- **Leaving an unused allowance.** A `textlint.filters.allowlist.allow` entry that no checked text contains is reported as `unused-proper-noun`. Remove it.
- **Writing the `msch` key.** msch reads no `msch` key. Each setting under it is reported as `removed-setting` with what takes its place; a comment and a banned package have no setting that allows them.
- **Leaving a setting that does nothing.** An empty key is reported as `empty-setting`, a preset of a workspace such as `oracles` in the root as `misplaced-setting`, and a `files` pattern that matches no file as `unmatched-files`.
- **Installing a skill that a package ships.** A name in `skills` that an installed package also ships, such as `modern-web-guidance`, is reported as `packaged-skill`. Remove it and set `skills: true` for that package under `permissions` in `pnpm-workspace.yaml`. Only the skills of packages that a `package.json` of the repository names are linked, so add the package to `devDependencies` when it is there only through another package.
- **Keeping a verify job in the cache workflow.** `msch ci` removes it from `.github/workflows/cache.yml`, because the verify run of `main` saves the same caches when its `save-caches` is `"true"`.

## Completion

Run `vp run verify` at the repository root. The task is done when it loads the config, runs the added commands and reports no finding on the root `vite.config.ts`. Other findings are fixed with <skill:@r_masseater/msch#fix-msch-findings>.
