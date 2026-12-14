---
name: msch-repository-config
description: >
  Use when creating or changing the root vite.config.ts of a repository that uses @r_masseater/msch:
  repositoryConfig, the lint preset and its rule sets, extra root tasks, h56m
  allowances and textlint words. Not for settings that apply to one workspace only.
---

# msch-repository-config

The root `vite.config.ts` builds the whole configuration with `repositoryConfig` from `@r_masseater/msch/config`. It passes only what belongs to the repository. Everything shared by the owner's repositories comes from msch.

## Setup

1. Spread what `repositoryConfig` builds from the repository root into `defineConfig`. Write `msch` beside it as a literal.

   ```ts
   import { repositoryConfig } from "@r_masseater/msch/config";
   import { defineConfig } from "vite-plus";

   export default defineConfig({
     ...(await repositoryConfig({
       root: import.meta.dirname,
       textlint: { properNouns: ["個人情報保護法"] },
       run: { tasks: { "db-check-all": "vp run -r db:check" } },
       comments: { allow: [{ files: ["**/migrations/*.sql"], text: "> statement-breakpoint" }] },
     })),
   });
   ```

   It reads the workspaces from the root, and the Rust inputs of the cargo tasks when the root has a `Cargo.toml`.

2. Add `@r_masseater/msch/vite` to `types` in `tsconfig.json`. `defineConfig` then types `msch` and the vite-plus-adopt sections.

## What repositoryConfig returns

It returns `lint`, `fmt`, `staged`, `test` and `run`.
It also returns the vite-plus-adopt sections `commitlint`, `dependencyRules`, `fallow`, `h56m` and `textlint`.
Its `gitHooks` section makes `vp install` write the git hooks to `.vite-hooks/`: `vp staged` and `msch --staged` before a commit, the commit message check, `msch --pre-push` and `verify` before a push, and `vp install` whenever the branch moves, so a checkout never runs on stale dependencies or skills.
`msch --pre-push` merges new commits of the default branch and the pushed branch from `origin` and stops the push, so the next push checks the merged tree.
The `gitHooks` option replaces the commands of the hooks it names.
The hooks are generated, so the repository does not commit them.
The `comments` section is all the comment check allows; it bans every other comment.
Each entry of `allow` names its `files`, may name a place, and names one kind of content, all read with parsers rather than patterns.
The place is `above` a value const, an underived type or an export of TypeScript, or `after` a key or `within` top-level sections of a YAML or TOML file, on the line of that entry.
The content is a JSDoc tag and its value (`tag`, with `value` set to `"id"`, `"text"`, or a list of words, or left out for a bare tag), the exact text of a comment without its delimiters (`text`), a `key: value` field (`field`), a version (`version: true`) or the hashbang (`hashbang: true`).
A JSDoc block passes when it has no description and each of its tags, one per line and each at most once, matches an entry, so several tags share one block.
msch allows `@hime5 <id>` and `@hime5-distinct <reason>` above value consts and underived types, `@internal` and `@stability experimental|unstable` above exports, the hashbang, a version after a sha-pinned `uses`, and an `exit:` field within the deviation sections of `pnpm-workspace.yaml` and the `patch` tables of `Cargo.toml`.
The `comments` option adds a repository's own entries after these, and the check reports an entry of the option that no comment uses.
The `wism` section declares the layout of workspaces, crates and skills.

wism checks the layout and imports of every member workspace, Rust crate and skill.
Every workspace is a `module-tree`, and so is every Rust crate inside it.
The root tasks `y8`, `wism` and `fu4` run those tools on the `y8`, `wism` and `fu4` sections, and `verify` depends on them.
A Claude Code plugin, a workspace with `.claude-plugin/plugin.json`, is a `module-tree` rooted at the plugin directory instead of `src/`, because Claude Code fixes where its hooks, skills and commands go.

The `verify` task depends on every workspace's `verify` and on every root task except `test`.
A task added to `run.tasks` is therefore verified without listing it anywhere.
The pre-push hook runs `verify`, so it runs no tests.
The `ci` task depends on `verify`, the root `test` and every workspace's `test` and `cargo-test`, and the verify workflow of GitHub Actions runs it.
A test failure is therefore caught in CI on the default branch, not before a push.
The root `check` task depends on one `check:<workspace>` task for each workspace and one `check:.` task for the files outside every workspace.
Each runs `vp check` on its own paths and is cached on the files it reads, so the task cache and the remote cache keep each workspace's pass apart, and a session reuses the passes that CI stored for the default branch.
Every `check:*` task runs after the `entries` task, which writes the deploy and site entries to `node_modules/.msch/entries.json`.
The config reads that file instead of the sources, so a change to one source does not count as a change to every task that loads the config.
The root `tree-shaking` and `compat` tasks work the same way, with one `tree-shaking:<workspace>` task for each packed workspace and one `compat:<workspace>` task for each package that declares `engines.node`.
Each runs one after another after `msch`, and its cache leaves out the workspaces outside the workspace's dependency closure, so a change reruns only the packages that reach it.
The root `test` task runs through `msch changed`, after `msch`, so the tests do not share the cores with the checks.
It passes it only the workspaces whose files, dependencies or installed packages changed since the last pass.
It records passes under `node_modules/.cache/msch/changed`; delete that directory to test everything again.
`msch` checks the pnpm overrides again only when a file that pnpm resolves from changed since they last passed.
It records that pass under `node_modules/.cache/msch/overrides`; delete that directory to check them again.
The lint overrides already relax the rules for shadcn/ui components, public entries and deploy entries.
They also apply the decision rules for tests to `*.test.ts`.

## Checks cannot be turned off

Every check skips generated files, `**/fixtures/**` and `**/upstream/**`, and nothing else.
Fixtures are the inputs of a checker's tests, and upstream holds code copied from another project.
No option turns a rule off, lowers it to a warning, changes its preset options or takes a file out.
The `disabled-rule` check of `msch` resolves `vite.config.ts` and compares every section with what `repositoryConfig` built in the same run.
It reports a `vite.config.ts` that does not call `repositoryConfig`, each section that differs from what it built, each test project or task it built that is left out or changed, and each override, from `overrides` or a workspace, that turns a rule off, lowers it or changes a preset rule's options.
A section may only grow where Vite+ expects it: more test projects, more tasks, and other environment variables kept out of a task's cache key.
It also reports each command of msch's git hooks that a hook no longer runs.
A hook may wrap a command, such as `vp exec lap staged -- vp staged`, or run a task whose dependencies include it, such as `vp run ci` for `vp run verify`.
The `unused-proper-noun` check reports each word of `textlint.properNouns` that no text the Japanese checks read contains.
The `renovate-msch-preset` check reports a repository without a Renovate config, and a config whose `extends` leaves out the msch preset or does not put the vite-plus-adopt preset after it.
The `renovate-preset-override` check reports a Renovate config that sets a key the msch preset sets, turns Renovate off, ignores the preset, or sets `automerge: true` in a package rule.
The `disabled-rule` check also reports each config file that a tool would read from outside `vite.config.ts`.
The `suppression` check reports each comment that turns a check off, such as `oxlint-disable` or `@ts-expect-error`.
When a check reports something that is right, fix the code or text. When the check is wrong, fix the check in msch.

## Options

| Option      | Holds                                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`      | The repository root, `import.meta.dirname` of the root `vite.config.ts`                                                                                                                                                                                                                                                                                                           |
| `overrides` | Extra oxlint overrides that only add rules: each rule is `"error"`, `"deny"` or `["error", options]`, and options only for a rule the preset does not enable                                                                                                                                                                                                                      |
| `commit`    | `subjectScripts`, the Unicode scripts a commit subject must contain a character of, `["Hiragana", "Katakana", "Han"]` when left out                                                                                                                                                                                                                                               |
| `textlint`  | `properNouns`, names that may break the kanji run limit or end in `!` or `?`; `rules`, rules msch does not set; `pluginModules`, textlint plugins the repository brings; and `sources`, files checked apart from the other Markdown with their own `plugins` and `style` (`である` by default, `ですます` for articles)                                                           |
| `fallow`    | fallow settings of the whole repository, added to the msch preset: arrays are joined and objects merged. The preset already has the `*/*/bin/*.ts` entries, the Vite+ and Alchemy frameworks and the `boundaries` of the workspace groups the repository has (`apps`, `libs`, `tools`, `infra`, `plugins`) plus a `tests` zone. Settings of one workspace go in its `msch.fallow` |
| `markdown`  | `docs`, the y8 options that name the headings of AGENTS.md and skills                                                                                                                                                                                                                                                                                                             |
| `run`       | `tasks`, extra root tasks as `{ name: command }`; and `remoteCache`, the base URL of the remote task cache; msch appends the `name` of the root package.json                                                                                                                                                                                                                      |
| `usage`     | `endpoint`. Turns on usage metering, described below                                                                                                                                                                                                                                                                                                                              |
| `tools`     | Extra tools for vpa to install, added to `otelcol` and `weaver` that msch always installs                                                                                                                                                                                                                                                                                         |

### Usage metering

With `usage`, the `check` and `msch` tasks run with `USAGE_METER_SPOOL` set. The libraries that wrap their rules or functions with `usageMeter` from `@r_masseater/node-repo/usage-meter`, and the plugins that wism, y8 and fu4 load, count each call in memory and write one row per process to the SQLite database `node_modules/.cache/usage-meter.db`. The `usage` task runs after them: `msch usage` merges the rows and sends them once as an OTLP/HTTP JSON delta sum `code.usage.calls` to `<endpoint>/v1/metrics` without a key, so a proxy adds it. An unreachable endpoint or a 5xx keeps the rows for the next run, a 401 or 403 drops them, and neither fails `verify`. Without `usage` nothing is wrapped and nothing is sent.

## What msch reads from the repository

msch names no owner and has no setting for one. It reads these from the repository it runs in.

| Fact                            | Read from                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The owner                       | `git remote get-url origin`. A source of the `skills` section that the same owner holds must install with `skills: "all"`                                                                                                                                                                            |
| The scope of published packages | The scope most published packages of the repository use. A published package outside it is reported                                                                                                                                                                                                  |
| The repository's own plugins    | `.claude-plugin/marketplace.json`. When `.claude/settings.json` knows that marketplace from this repository, it enables every plugin                                                                                                                                                                 |
| A plugin's generated files      | The `plugin` export of the plugin's `plugin.ts`, made with `definePlugin` of `@r_masseater/agent-effect-plugins`, and the name and description of its `package.json`. msch writes Claude Code's plugin.json and hooks file and Antigravity's `.antigravity-plugin/plugin.json` and root `hooks.json` |
| The index skill                 | The installed skill whose directory has its plugin's name, `plugins/<plugin>/skills/<plugin>/SKILL.md`. Only that skill may name other skills in prose; others link them as `<skill:package#name>`                                                                                                   |
| The Renovate presets            | The `repository` field of the installed msch and vite-plus-adopt                                                                                                                                                                                                                                     |

Packages publish to the public npm registry, and installs go through Takumi Guard (`https://npm.flatt.tech/`).
`msch publish` talks to no credential service. It publishes with the `NODE_AUTH_TOKEN` of the job, and tags with `GITHUB_APP_TOKEN` when the job has one.

A published package that must work for any owner sets `publish.anyOwner: true` in its `msch` block. The `owner-name` check then reports the owner's name in that package. The full name of the package or of a dependency passes.

## Rule sets

`repositoryConfig` turns on every rule set without being asked. `decisionRules` applies to every TypeScript file except tests, and `tracedRules` to deploy entries, site entries and `*.server.{ts,tsx}`.

| Rule set        | Use                                                                                  |
| --------------- | ------------------------------------------------------------------------------------ |
| `remotionRules` | Workspaces that build videos with Remotion                                           |
| `videoRules`    | Video scripts: the words of each line and the rules of each series, given as options |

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

`introValues` gives the source text that each property of the `intro` cut must have. `afterIntro` does the same for the cut after it. Use them to keep shared beats or a fixed start time in one place. A missing or different value is fixed.

Run `vp lint --fix` to apply the fixes.

## Common mistakes

| Mistake                                                                           | Fix                                                                                                               |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Writing a workspace path in the root config                                       | The `root-workspace-path` check rejects it. Use the workspace's `msch` block                                      |
| Adding commitlint, textlint presets or `@ast-grep/cli` to the root `package.json` | msch already depends on them                                                                                      |
| Running effecttsgo rules on a plain oxlint                                        | Run `effect-tsgo patch --typescript --oxlint --tsrs` in `prepare`, so `vp check` lints on the Effect-patched tsrs |

This skill describes [`src/repository-config.ts`](../../src/repository-config.ts), [`src/repository-tasks.ts`](../../src/repository-tasks.ts), [`src/repository-text.ts`](../../src/repository-text.ts), [`src/define-lint-preset/index.ts`](../../src/define-lint-preset/index.ts), [`src/build-workspace-settings/index.ts`](../../src/build-workspace-settings/index.ts), [`src/repository-origin.ts`](../../src/repository-origin.ts), [`src/index-skill.ts`](../../src/index-skill.ts) and [`src/check-owner-names`](../../src/check-owner-names).
