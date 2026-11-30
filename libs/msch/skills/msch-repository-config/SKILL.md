---
name: msch-repository-config
description: >
  Use when creating or changing the root vite.config.ts of a repository that uses @r_masseater/msch:
  repositoryConfig, workspaceSettings, the lint preset and its rule sets, extra root tasks, h56m
  allowances and textlint words. Not for settings that apply to one workspace only.
metadata:
  type: core
  library: "@r_masseater/msch"
sources:
  - src/app/repository-config.ts
  - src/app/repository-tasks.ts
  - src/app/repository-text.ts
  - src/features/define-lint-preset/index.ts
  - src/features/build-workspace-settings/index.ts
  - src/shared/lib/owner-settings.ts
---

# msch-repository-config

The root `vite.config.ts` builds the whole configuration with `repositoryConfig` from `@r_masseater/msch/config`. It passes only what belongs to the repository. Everything shared by masseater's repositories comes from msch.

## Setup

1. Read the workspace settings, then spread `repositoryConfig` into `defineConfig`. Write `msch` beside it as a literal.

   ```ts
   import { repositoryConfig } from "@r_masseater/msch/config";
   import { decisionRules, tracedRules } from "@r_masseater/msch/lint";
   import { workspaceSettings } from "@r_masseater/msch/workspace-settings";
   import { defineConfig } from "vite-plus";

   const workspace = await workspaceSettings({
     root: import.meta.dirname,
     ruleSets: { decision: decisionRules, traced: tracedRules },
     dependencySets: {},
   });

   export default defineConfig({
     ...repositoryConfig({
       workspace,
       textlint: { kanji: ["個人情報保護法"] },
       run: { tasks: { "db-check-all": "vp run -r db:check" } },
     }),
     msch: { comments: { allow: [] } },
   });
   ```

2. Add `@r_masseater/msch/vite` to `types` in `tsconfig.json`. `defineConfig` then types `msch` and the vite-plus-adopt sections.

## What repositoryConfig returns

It returns `lint`, `fmt`, `staged`, `test` and `run`.
It also returns the vite-plus-adopt sections `commitlint`, `dependencyRules`, `h56m` and `textlint`.
The `wism` section declares the layout of workspaces, crates and skills.

wism checks the layout and imports of every member workspace, Rust crate and skill.
The `verify` task depends on every workspace's `verify` and on every root task.
A task added to `run.tasks` is therefore verified without listing it anywhere.
The root `check` and `test` tasks run through `msch-changed`.
It passes them only the workspaces whose files, dependencies or installed packages changed since the last pass.
The `check` task passes `--batch-sources 1000` and runs the command once per batch of at most 1000 source files.
The peak memory of the type-aware lint then follows the largest batch, not the size of the repository.
A batch that passes is recorded on its own, so a later run repeats only the batches that failed.
It records passes under `node_modules/.cache/msch/changed`; delete that directory to check everything again.
`msch` checks the pnpm overrides again only when a file that pnpm resolves from changed since they last passed.
It records that pass under `node_modules/.cache/msch/overrides`; delete that directory to check them again.
The lint overrides already relax the rules for shadcn/ui components, public entries and deploy entries.
They also apply `decisionTestRules` to `*.test.ts`.

## Options

| Option      | Holds                                                                                                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace` | The result of `workspaceSettings`                                                                                                                                                         |
| `overrides` | Extra oxlint overrides for the repository                                                                                                                                                 |
| `secrets`   | `lines` and `paths` regular expressions that h56m accepts as public. `secretsOf` from `@r_masseater/msch/config` returns the same `h56m` section for a repository that sets only that one |
| `textlint`  | `ignores`, `kanji` words allowed past the kanji run limit, `technicalWriting` and `rules` settings, `filters` and `sources`                                                               |
| `run`       | `tasks`, extra root tasks as `{ name: command }`; and `remoteCache`, the URL of the remote task cache that every `vp run` reads                                                           |

## Owner settings

msch checks whose packages a repository publishes and where its packages and agent tools come from. The root `msch` block names them. A key that is left out keeps masseater's value.
Changing a key moves the checks to the new place and keeps them as strict.

| Key                  | Holds                                                                                                                                                                                                         | Left out                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `packages.scope`     | The scope every published package uses. Dependencies in it, or in the scope of any workspace, are looked up in `packages.registry`                                                                            | `@r_masseater`                             |
| `packages.registry`  | The registry that `msch-publish` publishes to and that msch reads own-scope versions from. Other registries than the public npm one get no provenance or public access, and their READMEs need not be English | `https://registry.npmjs.org/`              |
| `installs.registry`  | The registry `pnpm-workspace.yaml` must install from. pnpm's default is the public npm registry, so no `registry` line is needed for it                                                                       | `https://npm.flatt.tech/` (Takumi Guard)   |
| `agents.marketplace` | `{ name, repository, plugins }`: the Claude Code marketplace `.claude/settings.json` must know and the plugins it must enable                                                                                 | masseater-dev from masseater/masseater.dev |
| `agents.skills`      | `{ repository, root }`: the skill repository the `skills` section must install with `skills: "all"`, or `"marketplace"` when the skills ship as marketplace plugins                                           | masseater/skills                           |
| `broker`             | `{ url, audience }`: the credential broker that takes the GitHub Actions OIDC token, or `false` to use the tokens already in the environment                                                                  | credentials.masseater.dev                  |

This is the block of a repository that publishes privately to GitHub Packages and installs from the default registry.

```ts
msch: {
  packages: { scope: "@example-org", registry: "https://npm.pkg.github.com" },
  installs: { registry: "https://registry.npmjs.org" },
  agents: {
    marketplace: { name: "example-tools", repository: "example-org/agent-tools", plugins: ["helper"] },
    skills: "marketplace",
  },
  broker: false,
},
```

Its publish job sets `registry-url: https://npm.pkg.github.com` in `actions/setup-node`.
The job grants `packages: write` and passes `NODE_AUTH_TOKEN`.
msch reads own-scope versions with `NODE_AUTH_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`.

## Rule sets

`workspaceSettings` takes `ruleSets` and `dependencySets`. A workspace names them with `use`, so the values stay in the root.

| Rule set        | Use                                                                                    |
| --------------- | -------------------------------------------------------------------------------------- |
| `decisionRules` | Each check costs a request, so the preset leaves them off. Name them only where needed |
| `tracedRules`   | Worker code that records spans with @r_masseater/masseater-utils/workers-tracing       |
| `remotionRules` | Workspaces that build videos with Remotion                                             |
| `videoRules`    | Video scripts: the words of each line and the rules of each series, given as options   |

## Video script rules

`videoRules({ say, series, banned })` returns the rule set for video scripts.
A script is an object literal with `cuts`, whose cuts have `say` arrays.

`msch-lint/video-say` checks each `say` string.
It removes a space between Japanese and Latin letters or digits, and replaces each `say.terms` word outside `{漢字|よみ}` ruby.
It reports each `say.banned` word with its reason, and more than `say.maxEmphasis` `**` runs in one line.

`msch-lint/video-readings` reports a Latin word in a line that no key of the script's `readings` covers.

`msch-lint/video-series` reads the script's `series` string and applies the options of that series.
It sets each `values` entry to the given source text and removes every property named in `banned`.
It checks every cut's `voice` against `voices`, and the first and last speaker against `opener` and `closer`.
With `intro: "beats"`, the `intro` cut needs `at` and `|` parts. With `intro: "plain"`, both are removed.

`afterIntro` gives the source text that each property of the cut after the `intro` cut must have. Use it for a fixed start time. A missing or different value is fixed.

Run `vp lint --fix` to apply the fixes.

## Common mistakes

| Mistake                                                                           | Fix                                                                                                               |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Writing a workspace path in the root config                                       | The `root-workspace-path` check rejects it. Use the workspace's `msch` block                                      |
| Adding commitlint, textlint presets or `@ast-grep/cli` to the root `package.json` | msch already depends on them                                                                                      |
| Running effecttsgo rules on a plain oxlint                                        | Run `effect-tsgo patch --typescript --oxlint --tsrs` in `prepare`, so `vp check` lints on the Effect-patched tsrs |
