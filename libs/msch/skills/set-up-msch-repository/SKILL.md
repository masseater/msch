---
name: set-up-msch-repository
description: Use when adding @r_masseater/msch to a repository, or when changing the root vite.config.ts of a repository that already uses it, such as adding a verify command, a git hook command, a lint rule, a comment allowance, a textlint proper noun, a remote task cache or a Vitest project. Covers repositoryConfig from @r_masseater/msch/config, which options carry each change, and how to add settings next to what it builds without msch reporting them as weakened. Not for the msch block of a single workspace's vite.config.ts, and not for fixing findings that msch reports in code.
---

# set-up-msch-repository

The root `vite.config.ts` of a repository that uses msch is the object `repositoryConfig` builds, spread into `defineConfig`. msch keeps the last object `repositoryConfig` built and compares the exported config with it ([built-weakenings.ts](../../src/built-weakenings.ts), [config-weakenings.ts](../../src/config-weakenings.ts)). Every change to a built section therefore goes in through the options of `repositoryConfig`; only settings it does not build are added beside it.

## Setup

Install msch. It needs Node.js 26.13.1 or later and Vite+, and pnpm installs its peers with it.

```sh
vp add -D @r_masseater/msch
```

msch applies the packages of its own scope among its dependencies and peers, such as `@r_masseater/h56m` and `@r_masseater/vite-plus-adopt`, by itself. The repository does not list them in a `package.json`, import them or configure them.

Write the root `vite.config.ts`. The module-scope constant carries a `@hime5` concept id, because msch runs the concept check hime5 on every TypeScript file.

```ts
import { repositoryConfig } from "@r_masseater/msch/config";
import { defineConfig } from "vite-plus";

/** @hime5 acme.vite-config.built */
const built = await repositoryConfig({ root: import.meta.dirname });

export default defineConfig(built);
```

Declare the `msch` key that workspace configs use in the root `tsconfig.json`:

```json
{
  "compilerOptions": {
    "types": ["node", "@r_masseater/msch/vite"]
  }
}
```

Let the package manager install the skills and tools msch lists, and approve the skills of msch:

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

The `package.json` above is the root one; `scripts` holds only lifecycle scripts such as `prepare`, and every other command is a task. Then run `vp install` and `vp exec msch`.

## Core Patterns

### Pass each change through the options

`RepositoryOptions` in [repository-config.ts](../../src/repository-config.ts) lists the options. Each one changes a section that msch then still recognizes as its own.

| Option                                           | What it changes                                                                                           |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `root`                                           | Required: the repository root, normally `import.meta.dirname`.                                            |
| `run.tasks`                                      | Adds named shell commands as tasks that `verify` depends on.                                              |
| `run.remoteCache`                                | Shares the task cache at this base URL; msch appends the root package name.                               |
| `gitHooks`                                       | Replaces the command list of each hook named; the other hooks keep the lists msch builds.                 |
| `overrides`                                      | Adds oxlint overrides. Each rule is `"error"`, `"deny"` or a list that starts with one of them.           |
| `comments.allow`                                 | Adds comment allowances to the defaults msch allows.                                                      |
| `textlint`                                       | `properNouns`, extra `rules`, `pluginModules` and `sources` for the Japanese checks.                      |
| `markdown`, `fallow`, `tools`, `usage`, `commit` | Options of the Markdown checks, fallow, the tool installer, the usage meter and the commit subject check. |

A full example that adds a verify command, keeps the pre-commit commands msch needs while wrapping one, turns on an extra rule and shares the cache:

```ts
import { repositoryConfig } from "@r_masseater/msch/config";
import { defineConfig } from "vite-plus";

/** @hime5 acme.vite-config.built */
const built = await repositoryConfig({
  root: import.meta.dirname,
  run: {
    tasks: { "db-check": "vp run -r db:check" },
    remoteCache: "https://cache.example.com/projects",
  },
  gitHooks: {
    "pre-commit": ["GOMEMLIMIT=4GiB vp staged", "vp exec msch --staged"],
  },
  overrides: [{ files: ["apps/web/src/**"], rules: { "eslint/no-console": "error" } }],
});

export default defineConfig(built);
```

A hook list passed in `gitHooks` replaces the built list for that hook, so it must still run every command msch puts there: `vp staged` and `vp exec msch --staged` before a commit, `vp exec msch --commit-msg` with the hook's first argument, the message file,, `vp exec msch --pre-push` and `vp run verify` before a push ([repository-tasks.ts](../../src/repository-tasks.ts)). A command counts when the hook command ends with it, or when the hook runs `vp run <task>` and that task depends on it.

### Add settings next to the built ones

Spread the built object first and change only what it does not build. Test projects are added after the built projects, and `passWithNoTests` stays as built. Sections `repositoryConfig` does not build, such as `skills`, are added freely.

```ts
import { repositoryConfig } from "@r_masseater/msch/config";
import { Option } from "effect";
import { defineConfig } from "vite-plus";

/** @hime5 acme.vite-config.built */
const built = await repositoryConfig({ root: import.meta.dirname });

/** @hime5 acme.vite-config.built-projects */
const builtProjects = Option.fromNullishOr(built.test).pipe(
  Option.flatMap((test) => Option.fromNullishOr(test.projects)),
  Option.getOrElse(() => []),
);

export default defineConfig({
  ...built,
  test: {
    ...built.test,
    projects: [
      ...builtProjects,
      { test: { name: "actions", root: ".github/actions", include: ["*/*.test.ts"] } },
    ],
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

`repositoryConfig` builds one Vitest project per workspace that has no `test` task of its own. A workspace setting belongs in that workspace's `vite.config.ts`; read <skill:@r_masseater/msch#configure-msch-workspace> for it.

## Common Mistakes

Unless a rule is named, each of these is reported as `disabled-rule` on the root `vite.config.ts` ([disabled-rules.ts](../../src/disabled-rules.ts)).

- **Exporting a config without `repositoryConfig`.** msch cannot tell what was left out and reports that `vite.config.ts does not call repositoryConfig`. Spread its result into `defineConfig`.
- **Replacing a built section.** Writing `lint`, `fmt`, `staged`, `textlint`, `y8`, `wism`, `fu4`, `h56m`, `commitlint` or `dependencyRules` by hand, even as `{ ...built.lint, overrides: [...] }`, is reported as `<section> differs from what repositoryConfig builds`. Pass the change through the matching option.
- **Turning a rule off or down.** An override that sets a rule to `"off"`, `"warn"` or `"allow"`, or changes the options of a rule the preset already sets, is reported by the rule's name. Fix what the rule reports instead.
- **Replacing `test.projects`.** `test: { projects: [extra] }` drops the workspace projects, so their tests never run, and drops `passWithNoTests`. Keep `...built.test` and the built projects first.
- **Editing a built task.** Changing the `command`, `cache` or `dependsOn` of `verify`, `test`, `msch` or another built task is reported; making `verify` depend on `test` is reported too, because tests run in CI through `ci`. Add work as another task through `run.tasks`.
- **Keeping a side config.** `.oxlintrc.json`, `eslint.config.*`, `.textlintrc`, `.markdownlint*`, `knip.json` and similar files are reported, because msch cannot see whether they turn rules off. Delete them; every check setting comes from `vite.config.ts`.
- **Using a package msch applies.** Listing `@r_masseater/h56m`, `@r_masseater/vite-plus-adopt` or another package msch applies in a `package.json`, or importing it, is reported as `applied-package`. Remove the use; msch applies it.
- **Leaving an unused allowance.** A `textlint.properNouns` entry that no checked text contains is reported as `unused-proper-noun`, and a `comments.allow` entry no comment matches as `unused-comment-allowance`. Remove them.

## Completion

Run `vp exec msch` at the repository root. The task is done when it reports no `disabled-rule` finding on the root `vite.config.ts` and `vp run verify` runs the added commands. Other findings are fixed with <skill:@r_masseater/msch#fix-msch-findings>.
