---
name: release-msch-workspace
description: Use when a workspace of a repository that uses @r_masseater/msch is to be published to npm or as a GitHub Release, or when deciding what its next version will be. Covers making a package publishable for the first time, choosing the commit type that raises the version as intended, understanding the release pull request and the publish workflow, publishing one workspace by hand, or fixing a hand-set-version or install-size finding. Not for building the package's pack settings or for other findings.
---

# release-msch-workspace

msch releases each workspace from its commits. A pull request changes code and never the `version` of a released package; on the default branch, `msch publish propose` raises the versions in its own release pull request, and `msch publish dispatch` starts the publish workflow for every version that is not out yet and whose dependencies are out with no change since their release ([package-versions.ts](../../src/check-version-downgrades/package-versions.ts), [release-changes.ts](../../src/publish-workspace/release-changes.ts), [following-raises.ts](../../src/publish-workspace/following-raises.ts)).

## 前提

- <skill:@r_masseater/msch#configure-msch-workspace>
- [bump.ts](../../src/publish-workspace/bump.ts)
- [manifest.ts](../../src/publish-workspace/manifest.ts)
- [install-size.ts](../../src/measure-install-size/install-size.ts)

## Setup

A workspace is published when its `package.json` is not `private` and its `version` is not `0.0.0`. A package that has never been released starts at `0.0.0`, and the first version is the one change to `version` made by hand: `0.0.0` to, for example, `0.1.0`. The workspace's `vite.config.ts` sets the install size budget that msch measures before publishing:

```ts
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: { publish: { installSize: "20 MB" } },
  pack: await library({ directory: import.meta.dirname }),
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

For each released workspace, `msch publish propose` reads the full messages of the commits since its release tag that touch files it ships, including files of the private workspace packages it depends on. Changes only under `test/`, `tests/`, `fixtures/` or `__tests__/`, to `*.test.*` files, or to `AGENTS.md`, `CLAUDE.md` or `CHANGELOG.md` raise nothing. Neither does a `vite.config.ts` that differs from the released one only in its `msch`, `test`, `lint`, `fmt` or `staged` section or in the `cache` of its tasks, nor a `package.json` that differs only in `bugs`. The strongest commit decides the raise:

| Commit message                                     | Raise                                     |
| -------------------------------------------------- | ----------------------------------------- |
| `feat(kit): …`                                     | minor                                     |
| `feat(kit)!: …`, or a `BREAKING CHANGE:` footer    | major; minor while the major version is 0 |
| any other type, such as `fix`, `refactor`, `chore` | patch                                     |

With squash merges, the pull request title becomes the commit header, so it carries the type. A prerelease version such as `1.0.0-rc.1` is not raised.

A published package names the other packages of its own scope by their exact version: a dependency written `workspace:*` is packed as that workspace's version and kept exact, while packages of other scopes are widened to `^`. So the release pull request raises by a patch every released workspace whose version on npm names a workspace it lists through `workspace:*` in `dependencies`, `peerDependencies` or `optionalDependencies` at a version other than the one the release leaves that workspace at, whether that workspace is raised in the same pull request or was raised earlier without it, and its next version names the new one. A version counts as released once its tag exists, or once npm holds its provenance while the tag is still missing.

### Follow a change to npm

1. Merge the pull request with the code change and its Conventional Commit title.
2. The `release` workflow on the default branch runs `msch publish propose main`, which opens or updates the pull request `chore(release): 公開する版を上げる` from the branch `msch/release`, raising every changed workspace.
3. Merge that pull request; its commits start with `chore(release):`, so msch accepts the raised versions.
4. The same workflow runs `msch publish dispatch main`, which starts in parallel the `publish` workflow for each version that has no tag yet and whose dependencies are out, skipping a workspace whose publish run is still going or failed on that commit. A workspace whose dependency changed since its last release waits until the release pull request raises that dependency, because its published version would name a version on npm that lacks the change. Each `publish` run that publishes starts the `release` workflow again, which starts the next dependency wave, so nothing runs by hand. Each `publish` run plans with `msch publish plan <directory>`, publishes with `msch publish npm <directory>` and `msch publish release <directory>`, and tags the published commit `<unscoped name>-v<version>`. A GitHub Release is made for the root package and for a workspace whose release build leaves assets.

To publish one workspace by hand, dispatch the `publish` workflow on the default branch with its directory as the `workspace` input, such as `libs/kit`. Its plan fails while a dependency is not out or changed since its release.

## Common Mistakes

- **Raising a version in a feature pull request.** A changed `version` of a released package is reported as `hand-set-version` unless every commit since the base starts with `chore(release):`. Keep the released version; the release pull request raises it, so two changes never claim the same version.
- **Expecting `feat!` to publish 1.0.0.** While the major version is 0, a breaking change raises the minor version, so `0.4.2` becomes `0.5.0`.
- **A version left at `0.0.0`.** Such a package is never proposed or published. Set the first version by hand.
- **Squashing with a message nobody linted.** The hooks lint the commits of the branch, not the message given to the squash merge. The `verify` workflow lints it only on the default branch, where it cannot be rewritten, and a body line over 100 characters fails there and holds back the release pull request. Write the message to a file and run `vp exec msch --commit-msg <file>` on it before merging.
- **Raising `installSize` first.** When installing the package adds more than `msch.publish.installSize`, msch reports `install-size` with the largest dependencies. Make a dependency imported from only some entries an optional peer, make one the installing project already has a peer, or replace a heavy one; raise the budget only when none applies.

## Completion

Before merging the code change, `vp exec msch` reports no `hand-set-version` or `install-size` finding for the workspace. After the release pull request is merged, the tag `<unscoped name>-v<version>` exists and the version is on npm; if not, read the failed job of the `publish` workflow for that workspace.
