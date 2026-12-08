import { mustSucceed, outputOf, succeeds } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Config, Effect, Option, Schema, pipe } from "effect";
import semver from "semver";

import { REGISTRY_FLAGS } from "./dependencies.ts";
import { goesToNpm, tagOf } from "./manifest.ts";
import { provenanceCommit } from "./provenance.ts";

/**
 * Placeholder version that is never a real release and so never gets a backfilled tag.
 * @hime5 msch.tags.unversioned
 */
const UNVERSIONED = "0.0.0";

/**
 * How many tag lookups run at once while finding untagged versions.
 * @hime5 msch.tags.lookup-concurrency
 */
const LOOKUP_CONCURRENCY = 4;

/** Decodes the JSON array of versions npm view prints for a package. */
const Versions = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/**
 * Workspace directory with its manifest, the unit whose release tags are backfilled.
 * @internal
 */
export interface Workspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/**
 * Git tag and the commit it should point to.
 * @internal
 */
export interface Revision {
  readonly tag: string;
  readonly sha: string;
}

/**
 * Tells whether a git tag already exists in the GitHub repository.
 * @internal
 */
export const tagged = Effect.fn("publish.tagged")(function* tagged(tag: string) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  return yield* succeeds({
    command: "gh",
    args: ["api", `repos/${repository}/git/ref/tags/${tag}`],
  });
});

/**
 * Environment that passes the GitHub App token to gh when one is configured, so created tags can
 * trigger workflows.
 * @hime5 msch.tags.token-env
 */
const tokenEnv = Config.option(Config.String("GITHUB_APP_TOKEN")).pipe(
  Effect.map(
    Option.match({
      onNone: (): Readonly<Record<string, string>> => ({}),
      onSome: (value): Readonly<Record<string, string>> => ({ GH_TOKEN: value }),
    }),
  ),
);

/**
 * Creates a git tag at a commit through the GitHub API.
 * @internal
 */
export const createTag = Effect.fn("publish.createTag")(function* createTag({
  tag,
  sha,
}: Revision) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const env = yield* tokenEnv;
  yield* Effect.logInfo(`tagging ${tag} at ${sha}`);
  yield* mustSucceed({
    command: "gh",
    env,
    args: [
      "api",
      "-X",
      "POST",
      `repos/${repository}/git/refs`,
      "-f",
      `ref=refs/tags/${tag}`,
      "-f",
      `sha=${sha}`,
    ],
  });
});

/** Tells whether a version is a real stable release rather than a placeholder or prerelease. */
const isRelease = (version: string): boolean =>
  version !== UNVERSIONED && semver.valid(version) !== null && semver.prerelease(version) === null;

/** Lists the stable versions of a package on npm other than the one in its manifest. */
const publishedVersions = Effect.fn("publish.publishedVersions")(function* publishedVersions({
  directory,
  manifest,
}: Workspace) {
  if (!goesToNpm(manifest)) {
    return [];
  }
  const text = yield* outputOf({
    command: "npm",
    args: ["view", manifest.name, "versions", "--json", ...REGISTRY_FLAGS],
    cwd: directory,
  }).pipe(Effect.orElseSucceed(() => "[]"));
  const versions = yield* Schema.decodeEffect(Versions)(text).pipe(
    Effect.orElseSucceed((): readonly string[] => []),
  );
  return pipe(
    versions,
    Arr.filter((version) => isRelease(version) && version !== manifest.version),
  );
});

/**
 * Lists the published versions of a workspace that have no git release tag yet.
 * @internal
 */
export const untaggedVersions = Effect.fn("publish.untaggedVersions")(function* untaggedVersions(
  workspace: Workspace,
) {
  const versions = yield* publishedVersions(workspace);
  return yield* Effect.filter(
    versions,
    (version) =>
      tagged(
        tagOf({ directory: workspace.directory, name: workspace.manifest.name, version }),
      ).pipe(Effect.map((found) => !found)),
    { concurrency: LOOKUP_CONCURRENCY },
  );
});

/** Tags a published version at the commit its npm provenance names, warning when it has none. */
const backfillVersion = Effect.fn("publish.backfillVersion")(function* backfillVersion(
  workspace: Workspace,
  version: string,
) {
  const { directory, manifest } = workspace;
  const tag = tagOf({ directory, name: manifest.name, version });
  const commit = yield* provenanceCommit({ name: manifest.name, version });
  if (Option.isNone(commit)) {
    yield* Effect.logWarning(`${tag} has no npm provenance, so it stays untagged`);
    return;
  }
  yield* createTag({ tag, sha: commit.value });
});

/**
 * Creates the missing release tags of every published version of a workspace.
 * @internal
 */
export const backfillTags = Effect.fn("publish.backfillTags")(function* backfillTags(
  workspace: Workspace,
) {
  const versions = yield* untaggedVersions(workspace);
  yield* Effect.forEach(versions, (version) => backfillVersion(workspace, version), {
    concurrency: 1,
    discard: true,
  });
});
