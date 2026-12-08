---
name: msch-publishing
description: >
  Use in a repository that depends on @r_masseater/msch when releasing a workspace: publishing an
  npm package, shipping an app's installers as a GitHub Release, raising a version, or adding a
  release build to a workspace. msch publish is the one release path for both.
---

# msch-publishing

A version raised on main is the only release request, and only the release pull request raises one. A push to main runs `msch publish dispatch main`, which starts the `publish` workflow for every workspace whose version is not on npm, not released or not tagged yet, and then `msch publish propose main`, which opens or updates the release pull request on the `msch/release` branch. The publish steps themselves run only from `workflow_dispatch`, and msch reports release-please, a workflow that runs `msch publish plan`, `npm` or `release` from another trigger, and one that runs `msch publish dispatch` without `msch publish propose`.

## Release a workspace

1. Merge the change without touching `version`; `hand-set-version` reports a version changed by hand. A new workspace, or one still at `0.0.0`, sets its first version in its own PR.
2. `msch publish propose` raises the version of every workspace whose shipped files, or those of a private workspace it bundles, changed since the tag of its current version. The largest change among those commits decides the step: a breaking change (`!` or a `BREAKING CHANGE:` footer) is major, which stays minor before 1.0.0, `feat` is minor, and anything else is a patch. It raises the `Cargo.toml` and `src-tauri/Cargo.toml` of the workspace and their `Cargo.lock` entries with it. It writes the commit through the GitHub API with `GH_TOKEN`, which must be a token whose pull requests start the checks, such as the `GITHUB_APP_TOKEN` of the credentials action, and closes the release pull request when nothing waits.
3. Merge the release pull request. The `release` workflow starts `publish` for each raised workspace.

`msch publish propose` reads the commits since each tag. It finds each tag through the GitHub API and deepens a shallow checkout until it reaches them, so the job keeps the default checkout depth and gives it a token in `GH_TOKEN` that can read the repository and open pull requests.

To publish one workspace by hand, dispatch the `publish` workflow on main with its directory, such as `libs/y8` or `apps/yakusu`.

An AI agent merges the release pull request without asking the owner first. The owner's repositories are set up so that a release an agent starts on its own does no harm.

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

The `verify` workflow runs the check for the packages `msch publish compat-plan` lists, each as the `compat:<directory>` task with `vp run --ignore-depends-on`, so that a pass goes into the remote task cache. On a push to main it passes `--since` with the commit before the push, so the list holds only the packages whose own files or workspace dependencies changed, or every package when a root dependency or config file changed. The daily schedule passes nothing and runs without the remote cache, so it checks every package and a new upstream release that breaks a package shows up the same day. `msch publish npm` runs it again before it publishes.

The `compat` task of `vp run verify`, which the pre-push hook and the stop hook run, catches a missing dependency before the push instead of after it lands on main. It waits for one `compat:<directory>` task for each package the check covers, which run one after another after `msch` and are cached on the files the check reads, the build of every workspace it packs included, so a package whose files and workspace dependencies did not change since a pass on main or in the session is not checked again. The check builds with `--no-cache` for that reason, and because a `vp run` started inside a cached task cannot start a cached task. The `verify` job in CI leaves the package tasks out of `compat`, because the compat jobs above run them there.

## The workflow

The `publish` workflow runs `msch publish plan`, the builds and checks the plan lists, `msch publish npm` in the `npm` environment, and `msch publish release`, which tags the commit and uploads `release-assets/`. Runs for the same workspace are serialized and never cancelled; different workspaces publish independently.

This skill describes [`src/features/publish-workspace/publish-command.ts`](../../src/features/publish-workspace/publish-command.ts) and [`src/features/publish-workspace`](../../src/features/publish-workspace).
