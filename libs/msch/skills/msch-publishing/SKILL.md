---
name: msch-publishing
description: >
  Use in a repository that depends on @r_masseater/msch when releasing a workspace: publishing an
  npm package, shipping an app's installers as a GitHub Release, bumping a version, or adding a
  release build to a workspace. msch publish is the one release path for both.
---

# msch-publishing

A version bump on main is the only release request. A push to main runs `msch publish dispatch main`, which starts the `publish` workflow for every workspace whose version is not on npm, not released or not tagged yet. The publish steps themselves run only from `workflow_dispatch`, and msch reports release-please and any workflow that runs `msch publish plan`, `npm` or `release` from another trigger.

## Release a workspace

1. Bump `version` in the workspace's `package.json` in a PR. When the workspace has a `Cargo.toml` or `src-tauri/Cargo.toml`, bump its version too; msch reports a mismatch.
2. Merge the PR. The `release` workflow starts `publish` for the workspace.

To publish one workspace by hand, dispatch the `publish` workflow on main with its directory, such as `libs/y8` or `apps/yakusu`.

When the release adds a check or makes one stricter, run it against the latest main of every repository that depends on msch before merging. List them with `gh api -X GET search/code -f q='"@r_masseater/msch" filename:pnpm-workspace.yaml user:<owner>' --jq '.items[].repository.full_name'`, where `<owner>` is the owner in `git remote get-url origin`, instead of a list written down, because a written list misses new consumers; 0.74.0 broke the main of a consumer that such a list left out. Confirm that the check reports nothing that those repositories legitimately do, and fix what it rightly reports in each of them before the release, so that the Renovate update of msch lands on a green main. Count usage in a current checkout of each repository, because an old checkout hides what the newest commits added; 0.64.0 wrongly forbade `@stability` and `oxlint-disable` that way. When the release removes an allowance, grep every consumer for the removed entry first.

An AI agent merges a version bump without asking the owner first. The owner's repositories are set up so that a release an agent starts on its own does no harm.

A version that is already on npm or already has a GitHub Release with assets is skipped, so dispatching twice is safe. A version that is published but has no tag, including an older version, gets its tag on the next dispatch, on the commit its npm provenance names. The tag is created with the `GITHUB_APP_TOKEN` of the job when it has one, because the workflow token cannot tag a commit that changes `.github/workflows`. `msch publish dispatch` starts the publish of a workspace only after the runs of its `workspace:` dependencies that put a new version on npm have succeeded, starts independent workspaces at the same time, and skips the workspaces that depend on a failed one. A publish started by hand while a `workspace:` dependency is not on npm at its current version is refused.

`msch publish` publishes to the public npm registry with provenance and public access. It asks no credential service for tokens: the job passes `NODE_AUTH_TOKEN` for npm and `GH_TOKEN` for GitHub, and `GITHUB_APP_TOKEN` when a token other than the workflow's must create the tag.

In the repository every dependency is an exact version, as the `version-range` check requires. When packing, msch publish widens each exact version in `dependencies` and `peerDependencies` to a `^` range, so users of the package can share one copy with their other dependencies. `optionalDependencies`, which hold the per-target native packages, stay exact.

A workspace with `.claude-plugin/plugin.json` is a Claude Code plugin that is installed from npm. Claude Code installs the dependencies of such a plugin only from a lockfile inside the package, at exact versions and without install scripts. For a plugin, msch publish therefore keeps `dependencies` exact, leaves `devDependencies` out of the packed `package.json`, and writes `npm-shrinkwrap.json` into the tarball when the plugin has dependencies. The lockfile takes versions published at least a day ago, like pnpm's default `minimumReleaseAge`, and takes newer ones only when nothing older fits. The plugin's own scope and its direct dependencies are exempt. List what the build bundles into `dist` in `devDependencies`, and keep in `dependencies` only what must be on disk, such as a package that loads a native addon. A plugin declares no `peerDependencies`, because nothing in the plugin cache provides them.

## What the workspace declares

`msch publish plan <directory>` reads the workspace and decides what to publish.

| Declaration                                               | Result                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| `package.json` without `private: true`                    | Builds, tests and publishes to npm with Trusted Publishing            |
| `native.binary` and `native.targets`                      | Builds each target on its OS and publishes one npm package per target |
| `release:linux`, `release:windows`, `release:macos` tasks | Builds on that OS; the task leaves its files in `release-assets/`     |
| `release:check:<os>` tasks                                | Checks the built files on that OS before anything is published        |
| `release:publish` task                                    | Runs after the GitHub Release exists, with the tag in `RELEASE_TAG`   |

Code written inside a package script, such as `node -e`, is reported by `inline-script`.

The tag is the package name without its scope, then `-v` and the version. The repository root (`.`) is tagged `v` and the version, and always gets a GitHub Release with generated notes, marked latest, even without assets; a template repository releases this way. Release builds run in the GitHub environment `<name>-release`, which holds signing keys. A workspace at version `0.0.0` only builds; it publishes nothing.

## Supported versions

A published package supports the latest major and minor of what it runs on, not one exact version. `engines.node` and each `peerDependencies` range start at the version the repository develops against, such as `>=26.13.1` and `^4.1.0`, and a peer range names no patch. A package that declares `engines.node` is checked by `msch publish compat <directory>`: it builds and packs the workspace and every workspace it depends on, installs the tarballs into a clean consumer, and imports every published export and starts every published bin on two runtimes. The floor case runs the newest patch of the lowest declared Node.js minor and, for each peer, a patch of its lowest minor no older than the lowest version its range admits, because npm takes the `latest` tag when it falls in the range, and a sibling workspace whose version is outside its peer floor comes from npm at that floor instead of from its tarball, so a peer range that admits a version without an API the package uses fails here. The latest case runs the newest Node.js of the same major with the declared peer ranges. An import or start that fails to load, as a missing module, an unexported subpath or a syntax error, fails the check; an error raised while the module runs does not. A package that needs a runtime dependency to load declares it as a required peer, not an optional one. A dependency that is reached only through a dynamic `import()`, loaded when a feature needs it, is not needed to load and can stay an optional peer.

For a plugin, the check also unpacks the tarball, installs its dependencies with `npm ci --ignore-scripts` from the `npm-shrinkwrap.json` inside it, as Claude Code does when it caches a plugin, and starts every published bin from there. A plugin with dependencies and no lockfile in its tarball fails.

The `verify` workflow runs the check for every package `msch publish compat-plan` lists, on every push to main and on the daily schedule, so a new upstream release that breaks a package shows up the same day. `msch publish npm` runs it again before it publishes.

The `compat` task of `vp run verify`, which the pre-push hook and the stop hook run, catches a missing dependency before the push instead of after it lands on main. It runs `msch publish compat-changed` through `msch changed`, so it checks only the packages whose own files or workspace dependencies changed since the check last passed. A dependency that breaks several consumers, such as moving code into a shared package, therefore rechecks every package that depends on it. The `verify` job in CI skips it, because the compat jobs above already check every package there.

The consumers of a package are checked against its new build before it publishes. `msch publish consumers <directory>` lists the repositories of the same owner that `GITHUB_APP_TOKEN`, or the signed-in `gh` when the job has none, can read, keeps the ones whose `package.json` or `pnpm-workspace.yaml` names the package or a workspace that depends on it, and for each one clones the default branch, installs it with the tarballs of the new build in place of the registry versions, and runs `vp run msch`. The install goes through a `.pnpmfile.cjs` that overrides every package of the build with its tarball, so a package that takes one of them as a peer gets the same copy, and the file is deleted afterwards and the tracked files are restored, so the checks read the manifests and the lockfile as committed. In CI the check also fails when the token sees no other repository of the owner, so a token that cannot list the consumers never passes as having no consumers. The check fails when the task exits with an error or leaves changed files, unless the same install and task also fail with the versions of the build's packages that are on npm now, which means the consumer was already broken without this build. Such a consumer is logged with that reason and skipped. The `consumers` job of `publish.yml` runs it in the `consumers` environment with a token that reads contents, and `msch publish npm` and the release wait for it, so a build that breaks a consumer never reaches npm. `compat-changed` runs it before the push when the session can list repositories and skips it when it cannot.

## The workflow

The `publish` workflow runs `msch publish plan`, the builds and checks the plan lists, `msch publish npm` in the `npm` environment, and `msch publish release`, which tags the commit and uploads `release-assets/`. Runs for the same workspace are serialized and never cancelled; different workspaces publish independently.

This skill describes [`src/features/publish-workspace/publish-command.ts`](../../src/features/publish-workspace/publish-command.ts) and [`src/features/publish-workspace`](../../src/features/publish-workspace).
