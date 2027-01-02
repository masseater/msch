---
name: release-msch-workspace
description: Use when a workspace of a repository that uses @r_masseater/msch is to be published to npm or as a GitHub Release, or when deciding what its next version will be. Covers making a package publishable for the first time, choosing the commit type that raises the version as intended, understanding the release pull request and the publish workflow, publishing one workspace by hand, or fixing a hand-set-version or install-size finding. Not for building the package's pack settings or for other findings.
---

# release-msch-workspace

msch releases each workspace from its commits. A pull request changes code and never the `version` of a released package; on the default branch, `msch publish propose` raises the versions in its own release pull request, and `msch publish dispatch` starts the publish workflow for every version that is not out yet and whose dependencies are out with no change since their release. Both the dispatcher and the publish workflow publish only a commit on which the job `verify` of the workflow `verify.yml` passed.

## 前提

- <skill:@r_masseater/msch#configure-msch-workspace>

## Setup

A workspace is published when its `package.json` is not `private` and its `version` is not `0.0.0`. A package that has never been released starts at `0.0.0`, and the first version is the one change to `version` made by hand: `0.0.0` to, for example, `0.1.0`. The workspace's `vite.config.ts` sets the install size budget that msch measures before publishing, and defines the `build` and `test` tasks that the publish workflow runs in the package. A released package without a `test` task is reported as `missing-test-task`:

```ts
import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: { "published-library": { installSize: "20 MB" } },
  pack: await library({ directory: import.meta.dirname }),
  run: {
    tasks: {
      build: { command: "vp pack", cache: lockedCache() },
      test: { command: "vp test run", cache: lockedCache() },
    },
  },
});
```

```json
{
  "name": "@acme/kit",
  "version": "0.1.0",
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "publishConfig": { "access": "public", "provenance": true }
}
```

## Core Patterns

### Raise the version through the commit message

For each released workspace, `msch publish propose` reads the full messages of the commits since its release tag that touch files it ships, including files of the workspace packages that its bundle takes in. A bundle also follows the npm packages it takes in: the commits that change a version or a patch of one of them in the root `pnpm-lock.yaml`. A package with `native` also follows the crates that its binary is compiled from: the commits that change one of them in the root `Cargo.lock`, and those that change a crate it takes in from another directory of the repository. Changes only under `test/`, `tests/`, `fixtures/` or `__tests__/`, to `*.test.*` files, or to `AGENTS.md`, `CLAUDE.md` or `CHANGELOG.md` raise nothing. Neither does a `vite.config.ts` that differs from the released one only in its `presets`, `test`, `lint`, `fmt` or `staged` section or in the `cache` of its tasks, nor a `package.json` that differs only in `bugs`. The strongest commit decides the raise:

| Commit message                                     | Raise                                     |
| -------------------------------------------------- | ----------------------------------------- |
| `feat(kit): …`                                     | minor                                     |
| `feat(kit)!: …`, or a `BREAKING CHANGE:` footer    | major; minor while the major version is 0 |
| any other type, such as `fix`, `refactor`, `chore` | patch                                     |

A workspace that only follows a dependency is raised by a patch. When the new range of a `workspace:` peer no longer overlaps the range that its last version published, the workspace is raised by at least a minor version, whatever its commits say, because whoever installs it must change that peer too.

With squash merges, the pull request title becomes the commit header, so it carries the type. A prerelease version such as `1.0.0-rc.1` is not raised.

A raise counts from the last version that was released, so a version that is raised but not on npm yet is raised further when a later commit calls for more: a `feat` that is merged while `0.4.3` waits for its publish run turns it into `0.5.0`. When npm already holds a newer version than the repository, for example after a revert of the release pull request, the raise starts from the newest version on npm and is at least a patch.

A published package names the other packages of its own scope by a `~` range, so it takes their later patches without a release of its own: a dependency written `workspace:*` is packed as `~` and that workspace's version, while packages of other scopes are widened to `^`. Platform packages in `optionalDependencies` and the dependencies of a Claude Code plugin stay exact. So the release pull request raises by a patch every released workspace whose version on npm names a workspace it lists through `workspace:*` in `dependencies`, `peerDependencies` or `optionalDependencies` by a range that the version the release leaves that workspace at falls outside of, whether that workspace is raised in the same pull request or was raised earlier without it, and its next version names the new one. A version counts as released once its tag exists, or once npm holds its provenance while the tag is still missing.

### Follow a change to npm

1. Merge the pull request with the code change and its Conventional Commit title.
2. The `release` workflow on the default branch runs `msch publish propose main`, which opens or updates the pull request `chore(release): 公開する版を上げる` from the branch `msch/release`, raising every changed workspace. Below each raise it lists the subjects of the commits behind it, or the dependency whose new version it follows.
3. Merge that pull request; its commits start with `chore(release):`, so msch accepts the raised versions.
4. When the job `verify` passed on the merged commit, the `release` workflow runs `msch publish dispatch main`, which starts in parallel the `publish` workflow for each version that has no tag yet and whose dependencies are out. It skips a workspace whose publish run is still going or ended without success on that commit; the next commit starts it again. When such a run failed only because GitHub gave one of its jobs no runner, it re-runs the failed jobs instead, up to the 20th attempt. A workspace whose dependency changed since its last release waits until the release pull request raises that dependency, because its published version would name a version on npm that lacks the change. The end of each `publish` run starts the `release` workflow again, which starts the next dependency wave, so nothing runs by hand.
5. Each `publish` run plans with `msch publish plan <directory>`, publishes with `msch publish npm <directory>` and `msch publish release <directory>`, and sets the tag `<unscoped name>-v<version>` on the commit that the provenance on npm names, which is not the commit of the run when an earlier run already published the version. It also adds the tags that older versions lack. A GitHub Release is made for the root package and for a workspace whose release build leaves assets. When an upload failed, the next run builds the assets again from the commit that the tag names, not from the head of main.

To publish one workspace by hand, dispatch the `publish` workflow on the default branch with its directory as the `workspace` input, such as `libs/kit`. The run ends without publishing while the job `verify` has not passed on that commit, a dependency is not out, or a dependency changed since its release; the log of its `plan` job names the reason. The `plan` job also fails when npm has no package of that name yet, and prints the steps that make it.

The tarball holds the files of the package that its Markdown files link to, and those that the added ones link to in turn, so a link in a skill or a README leads somewhere inside `node_modules` without listing its target in `files`.

### Ship a native add-on

`native` in `package.json` names the binary and its targets. The `publish` workflow builds each target on a runner of its system into `native/release/<binary>.<target>.node`, and `files` decides how it reaches npm:

- `files` lists `native/release`: the package carries the add-ons of every target, so there is one name on npm, and each install downloads all of them. `exports` maps `./native/*` to them, which is where `loadAddon` of `@r_masseater/vpa-lintframe` looks first.
- `files` does not list it: each target goes to npm as a package of its own, `<name>-<target>`, and `optionalDependencies` of the published package names them. Each of these names has to exist on npm with its trusted publisher before the first release.

```json
{
  "files": ["dist", "native/release"],
  "exports": {
    ".": "./src/index.ts",
    "./native/*": { "node-addons": "./native/*", "default": "./native/release/*" }
  },
  "native": { "binary": "kit", "targets": ["darwin-arm64", "linux-x64-gnu", "win32-x64-msvc"] }
}
```

A checkout holds no release build, and publint fails a pattern in `exports` that matches no file, so commit an empty `native/release/.gitkeep` with this form.

The compatibility check requires the add-on of its own machine from an installed copy, in the oldest and the newest Node.js that `engines` allows. A package that carries its add-ons is not published while the release build of a target is missing.

## Common Mistakes

- **Raising a version in a feature pull request.** A changed `version` of a released package is reported as `hand-set-version` unless every commit since the base starts with `chore(release):`. Keep the released version; the release pull request raises it, so two changes never claim the same version.
- **Expecting `feat!` to publish 1.0.0.** While the major version is 0, a breaking change raises the minor version, so `0.4.2` becomes `0.5.0`.
- **A version left at `0.0.0`.** Such a package is never proposed or published. Set the first version by hand.
- **Squashing with a message nobody linted.** The hooks lint the commits of the branch, not the message given to the squash merge. The `verify` workflow lints it only on the default branch, where it cannot be rewritten, and a body line over 100 characters fails there and holds back the release pull request. Write the message to a file and run `vp exec msch --commit-msg <file>` on it before merging.
- **Raising `installSize` first.** When installing the package adds more than `installSize` of the preset `published-library`, msch reports `install-size` with the largest dependencies. Make a dependency imported from only some entries an optional peer, make one the installing project already has a peer, or replace a heavy one; raise the budget only when none applies. With `installSize: { total: "20 MB", perEntry: "2 MB", entries: { "./cli": "12 MB" } }`, each subpath of `exports` has its own limit, and msch reports the dependencies that a subpath reaches beyond it as `entry-install-size`. Make a heavy one an optional peer and load it with `import()`.

## Completion

Before merging the code change, `vp exec msch` reports no `hand-set-version` or `install-size` finding for the workspace. After the release pull request is merged, the tag `<unscoped name>-v<version>` exists and the version is on npm. If not, read the failed job of the `publish` workflow for that workspace, or, when no such run exists, the log of the `release` workflow, which names each workspace that it holds back.
