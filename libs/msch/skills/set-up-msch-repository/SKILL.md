---
name: set-up-msch-repository
description: Use when adding @r_masseater/msch to a repository, or when changing the root vite.config.ts of a repository that already uses it, such as adding a verify command, a git hook command, a lint rule, a textlint proper noun, a remote task cache or a Vitest project. Covers defineConfig from @r_masseater/msch, which key carries each change and how it merges with what msch builds. Not for the msch block of a single workspace's vite.config.ts, and not for fixing findings that msch reports in code.
---

# set-up-msch-repository

The root `vite.config.ts` of a repository that uses msch exports what `defineConfig` from `@r_masseater/msch` returns. The object passed to it holds only what the repository adds; msch builds the rest from the repository and merges the two. msch then compares the exported config with what it built, so every change goes inside the call.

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

Objects merge key by key, and lists are joined with the entries of msch first. Any other value replaces the one msch builds. Write only what differs: a value that msch hands out already stays behind when msch changes it, so a copy in `dependencies` or `skills` is reported. The settings of a linter (`y8`, `fu4`, `wism`, `h56m`, `hime5`) become a layer on top of the settings of msch, as `extends` does.

| Key                      | What to write                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `run.tasks`              | Tasks of the repository. `verify` depends on each one.                                     |
| `run.cache.remote.url`   | Shares the task cache at this URL; msch ends it with the GitHub repository name.           |
| `gitHooks`               | Commands to add to a hook. One that runs a command of msch takes its place.                |
| `lint.overrides`         | oxlint overrides. Each rule is `"error"`, `"deny"` or a list that starts with one of them. |
| `msch.usage`             | The endpoint of the usage meter.                                                           |
| `textlint`               | Rules and sources of the Japanese checks. Proper nouns go in `filters.allowlist.allow`.    |
| `y8`                     | Rules and settings of the Markdown checks.                                                 |
| `fallow`                 | `rules` to turn on, `bannedDependencies` and `rulePacks`; nothing that leaves code out.    |
| `dependencies`, `skills` | Command-line tools and agent skills that `msch --prepare` installs.                        |
| `test.projects`          | Vitest projects that belong to no workspace. They run after the workspace projects.        |

msch hands out the skill `effect-ts` of `Effect-TS/skills`, and fallow runs with `production: true`, which leaves tests out when it looks for dead code. `msch --prepare` links the skills into `.agents/skills`, so keep `.agents/skills/*` in `.gitignore`.

An example that adds a verify command, wraps a hook command, turns on a rule, shares the cache and installs a skill:

```ts
import { defineConfig } from "@r_masseater/msch";

export default defineConfig({
  run: {
    tasks: { "db-check": { command: "vp run -r db:check" } },
    cache: { remote: { url: "https://cache.example.com/projects" } },
  },
  gitHooks: { "pre-commit": ["GOMEMLIMIT=4GiB vp staged"] },
  lint: {
    overrides: [{ files: ["apps/web/src/**"], rules: { "eslint/no-console": "error" } }],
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

`defineConfig` builds one Vitest project per workspace that has no `test` task of its own. A workspace setting belongs in that workspace's `vite.config.ts`; read <skill:@r_masseater/msch#configure-msch-workspace> for it.

## Common Mistakes

Unless a rule is named, each of these is reported as `disabled-rule` on the root `vite.config.ts`.

- **Exporting a config without `defineConfig` of msch.** The `defineConfig` of `vite-plus` builds nothing of msch, which reports that `vite.config.ts does not call defineConfig from @r_masseater/msch`.
- **Changing the returned config.** Spreading the result and writing a section again, such as `{ ...built, lint: { rules: {} } }`, is reported as `<section> differs from what defineConfig builds`. Write the change inside the call.
- **Turning a rule off or down.** A rule set to `"off"`, `"warn"` or `"allow"` in `lint`, or changed options of a rule the preset already sets, is reported by the rule's name. Fix what the rule reports instead.
- **Repeating a value of msch.** An entry of `dependencies` or `skills`, that equals what msch hands out is reported with its key. Remove it. Another value, such as another `commit` of a skill source, takes the place of the one of msch.
- **Leaving code out of fallow.** `entry`, `dynamicallyLoaded`, `framework`, `overrides`, every `ignore` key, `usedClassMembers`, `production` and any other key that changes what fallow checks is reported with its fix, and so is a rule that is not `"error"` or that msch already turns on. <skill:@r_masseater/msch#configure-msch-workspace> names what makes fallow find a file or a dependency.
- **Copying the compiler options.** A root `tsconfig.json` whose `extends` do not lead to `@r_masseater/msch/tsconfig` is reported as `shared-tsconfig`, and an option that repeats the value it inherits as `inherited-compiler-option`.
- **Editing a task of msch.** A `command`, `cache` or `dependsOn` written for `verify`, `test`, `msch` or another task of msch is reported; making `verify` depend on `test` is reported too, because tests run in CI through `ci`. Add work as another task.
- **Keeping a side config.** `.oxlintrc.json`, `eslint.config.*`, `.textlintrc`, `.markdownlint*`, `knip.json` and similar files are reported, because msch cannot see whether they turn rules off. Delete them; every check setting comes from `vite.config.ts`.
- **Using a package msch applies.** Listing `@r_masseater/vpa` or another package msch applies in a `package.json`, importing it, or running the command of a linter by hand is reported as `applied-package`. Remove the use; msch applies it.
- **Leaving `msch --prepare` out of the `prepare` script.** The lint then stops at the unknown plugin `effecttsgo`, and `missing-prepare` names the script. Running `effect-tsgo patch` by hand as well is reported as `effect-patch-command`.
- **Leaving an unused allowance.** A `textlint.filters.allowlist.allow` entry that no checked text contains is reported as `unused-proper-noun`. Remove it.
- **Allowing a comment or a banned package.** `msch.comments`, `msch.dependencies` and `msch.devDependencies` are reported as `removed-setting`. Delete the comment or stop using the package.
- **Leaving a setting that does nothing.** An empty key is reported as `empty-setting`, a workspace key such as `msch.oracles` in the root as `misplaced-setting`, and a `files` pattern that matches no file as `unmatched-files`.
- **Installing a skill that a package ships.** A name in `skills` that an installed package also ships, such as `modern-web-guidance`, is reported as `packaged-skill`. Remove it and set `skills: true` for that package under `permissions` in `pnpm-workspace.yaml`.
- **Keeping a verify job in the cache workflow.** `msch ci` removes it from `.github/workflows/cache.yml`, because the verify run of `main` saves the same caches when its `save-caches` is `"true"`.

## Completion

Run `vp run verify` at the repository root. The task is done when it runs the added commands and reports no `disabled-rule` finding on the root `vite.config.ts`. Other findings are fixed with <skill:@r_masseater/msch#fix-msch-findings>.
