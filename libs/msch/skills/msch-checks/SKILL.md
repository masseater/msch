---
name: msch-checks
description: >
  Use in a repository that depends on @r_masseater/msch: before changing code, config, workflows,
  skills or docs there, and whenever msch, its lint preset or a git hook reports a finding. msch holds
  the repository conventions as checks, so its findings stand in for a written rule list.
metadata:
  type: core
  library: "@r_masseater/msch"
sources:
  - bin/msch.ts
  - src/app/**
  - src/app/exits-command.ts
  - src/app/judge-command.ts
  - src/app/unbumped-command.ts
  - src/app/upstream-command.ts
---

# msch-checks

msch holds the repository conventions as checks. No list of those conventions is kept anywhere else, this skill included. Run msch to learn what a repository expects.

## Run the checks

Run `vp exec msch` at the repository root. It takes no subcommand, checks the whole repository and exits with 1 when it finds anything. `--json` prints the findings as JSON.

msch also runs every vite-plus-adopt check that the root `vite.config.ts` configures.
Those include h56m, commitlint and textlint.
Steiger, the dependency rules, fallow and the `legacy-scan` of modern-web-guidance run as well.
They read `VPA_BASE` (default `origin/main`) and other environment variables.
A task that runs msch therefore sets `cache: false`.

The lint preset `@r_masseater/msch/lint` reports the rest through `vp lint`, including the `msch-lint/*` rules.

## Upstream exits

Every overrides, patchedDependencies and packageExtensions entry in the root `pnpm-workspace.yaml` and every `[patch]` entry in the root `Cargo.toml` ends its line with `# exit: <condition>`. msch reports an entry without a condition it can check, and a deviation written anywhere else.

Run `vp exec msch exits` at the repository root to look the conditions up on npm, crates.io and GitHub. It exits with 1 when a condition is met or could not be checked, and `--json` prints the results as JSON. The root `daily` task runs it and passes whatever it finds, because the daily audit reads the met conditions from the log and a failed `daily` stays a sign of a broken job.

For a met condition, remove the entry and its patch file and run verify. If verify still needs the deviation, keep it and replace the condition with the next event that could end it.

## Judgment checks

A rule that no code can decide, such as a README that copies what the code shows or two skills that state the same rule, is judged by a model. `vp exec msch judge <cache directory>` lists every pair of a rule and a file, skips the pairs whose verdict is cached, judges the rest and reports each violation as a finding. `--json` prints the findings as JSON. It exits with 1 when it finds a violation or cannot decide a pair.

Run it from a cloud session as a step of the daily audit, not in `verify`, a hook or CI, because a model does not answer the same way twice. The cache directory must live outside the repository, such as a folder of the project, so that nothing is committed and every repository shares one cache. The cache key holds the rule, the model, the prompt version, the target file and the context files, so a verdict changes only when one of them changes.

A rule that reads one file goes to the Cloudflare decision model and needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. A rule that must read other files goes to a Claude Agent SDK query in a temporary folder that holds only the target file and the declared context files, with read-only tools. The SDK is an optional peer dependency: add `@anthropic-ai/claude-agent-sdk` to the devDependencies of the repository root. It runs on the logged-in subscription or `CLAUDE_CODE_OAUTH_TOKEN`, so no API key is needed. A violation must quote the offending text exactly. A verdict whose quote is not in the file is discarded as `judge-unknown`, as is a pair that could not be decided, and neither is cached, so the next run asks again.

To add a rule, add it to `JUDGE_RULES` in `src/features/judge-documents/model/judge-rules.ts` in msch's own repository, which the `repository` field of its `package.json` names, with its file globs, an English question that tells the model when to answer no, and a message that names the fix and its reason.

## Agent swarm

`msch agents <state directory>` has agents look for what the repository's rules and checks miss, from five viewpoints: the gap between the stated ideal and the code, conventions no check enforces, corrections the history repeats, prose that drifted from the code, and rules a static check could decide. For each viewpoint a lead agent reads the agent docs, the index skill, the skill list and the recent history that msch gathers, and plans questions. Investigators answer each question in parallel with read-only tools, and every finding must quote its file exactly. A lead agent then tries to refute each finding, and only the upheld ones are reported. The lead plans again with what was found until it has no new question or nothing new is upheld. A finding that a static check could decide says so, so the next step is to build that check into msch.

Each step is one SDK query whose answer is checked against a schema and, for a finding, against the file. A rejected answer is retried twice with the reason. Every step, finished or failed, is saved in the state directory with its prompt and the rejected answers, so a rerun resumes from the last finished step and the records show where the swarm went wrong. A viewpoint whose step fails three times is reported as `agent-check-failed`.

The daily task runs it after `msch refs` with the state directory under `RUNNER_TEMP`. It needs the SDK and Claude credentials, such as `CLAUDE_CODE_OAUTH_TOKEN`, in the daily workflow. Upload the state directory as an artifact to keep the records.

## Upstream of a reimplementation

A workspace that reimplements something records what it follows in the `upstream` field of its `package.json`, keyed by `npm:<package>`, `crate:<crate>` or `github:<owner>/<repo>`:

```json
"upstream": {
  "github:rhysd/actionlint": { "reviewed": "1.7.12", "verdict": "adopted", "reason": "The conformance fixtures were recorded from it." }
}
```

`reviewed` is the last upstream version whose changes were decided on, written without a `v`. `verdict` is `adopted` when the workspace now follows that version, `skipped` when the changes were read and nothing was taken, and `changed` when the way the workspace follows the upstream changed. `reason` says why. msch reports a record it cannot read as `upstream-record`.

Run `vp exec msch upstream` at the repository root to look up the releases after `reviewed`. It exits with 1 when an upstream released since or could not be checked, and `--json` prints the results as JSON. The root `daily` task runs it, with the same token handling as `msch refs`, and passes whatever it finds, as with `msch exits`, because the daily audit decides each release from the log. Prereleases count only when `reviewed` is one.

To clear a report, read the upstream changes, decide, and write the version you decided on, the verdict and the reason into the record.

## Reference links

A Markdown link whose destination is `github:<owner>/<repo>[/<path>][#<symbol>]` or `npm:<package>[@<version>]` points at a source. The version is an exact version or a dist-tag, not a range. The `docs/source-reference` rule of the y8 markdown check reports a destination in a form that cannot be looked up. A link to a path of a branch on github.com (`https://github.com/<owner>/<repo>/blob/<branch>/<path>`) is checked as the same kind of pointer, so a README can keep a link that readers can click.

Run `vp exec msch refs` at the repository root to look each target up on GitHub and npm. It reports a repository that moved or was archived, a path or symbol that is gone, a package or version that is not published and a deprecated version, and exits with 1 when it finds one or cannot check one. `--json` prints the results as JSON. The root `daily` task runs it after the native addons of the repository are built, because it reads Markdown through y8, and fails when it fails, and a private repository needs a token to be readable. The daily task reads `GITHUB_APP_TOKEN`, which the credentials action writes to `GITHUB_ENV`, and falls back to `GH_TOKEN`, which a workflow sets to `github.token`. `github.token` reads only the repository the workflow runs in and public ones.

## Versions of published packages

`unbumped-package` reports a published workspace that changed since the base (`origin/main`, or `VPA_BASE`) while its version is not above the version of the base and of `origin/main`. Two pull requests that claim the same version both look fine alone, and the second one is never published. Test files, fixtures, `AGENTS.md`, `CLAUDE.md` and `CHANGELOG.md` do not count as a change. Bump the version above the one `origin/main` holds. `msch unbumped` runs only this check, so a pull request check can run it against the merge commit with `VPA_BASE=HEAD^1` and catch a version that another merged pull request already claimed.

`msch published` runs in `verify`. It reports a `@r_masseater/*` or `@masseater.dev/*` dependency range that neither npm nor a sibling workspace satisfies. A sibling version that satisfies the range is being published by the push that brought it to main, so it is reported only when it is still off npm two hours after its `package.json` was last committed, which means its publish run failed. A sibling workspace that this change bumps is skipped, because it is published first. A lookup that fails reports nothing.

## Owner decisions

A rule that carries the marker `(owner, YYYY-MM-DD)` records a decision of the owner. `owner-decision-removed` reports a file that has fewer of these markers at `HEAD` than at the base (`origin/main`, or `VPA_BASE`), because a decision that was dropped or moved is lost unless someone says where it went. A commit between the base and `HEAD` passes the check by carrying the trailer `Owner-Decision-Moved: <new place>` when the decision moved to a stronger home, or `Owner-Decision-Revoked: <the owner's words>` when the owner revoked it. An empty trailer does not count. Rewording a rule keeps its marker and needs no trailer.

A skill whose directory starts with `principle-`, a plugin whose directory ends in `-principles`, and the `PRINCIPLE.md` of a library hold the principles of the owner. Procedures and methods live outside them, where agents keep them up to date. `owner-principle-changed` reports every file under `skills/principle-*/` or `plugins/*-principles/`, and every `PRINCIPLE.md`, that changed between the base and `HEAD` unless a commit in that range carries the trailer `Owner-Said: <the owner's words>`, quoted as the owner said them. An empty trailer does not count. An agent that finds a fact at odds with a principle records it as a lesson instead of changing the principle.

## Git hooks

| Hook       | Command                  |
| ---------- | ------------------------ |
| pre-commit | `msch --staged`          |
| commit-msg | `msch --commit-msg "$1"` |

## Act on a finding

Each finding names the file, the rule and the fix. Apply the fix the message gives.

Never silence a finding with an ignore list, a disable directive or an override. When a finding is wrong, fix the check in msch.
