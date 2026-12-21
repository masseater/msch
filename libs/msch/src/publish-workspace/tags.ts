import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Config, Effect, Option, pipe } from "effect";
import semver from "semver";

import { raiseBase } from "./bump.ts";
import { ghApiExists, npmVersions, repositoryOf } from "./existence.ts";
import { goesToNpm, tagOf } from "./manifest.ts";
import { provenanceCommit } from "./provenance.ts";

/** @hime5 msch.tags.unversioned */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.tags.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/**
 * @hime5 msch.tags.workspace
 * @internal
 */
export interface Workspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/**
 * @hime5 msch.tags.revision
 * @internal
 */
export interface Revision {
  readonly tag: string;
  readonly sha: string;
}

/** @internal */
export const tagged = Effect.fn(function* tagged(tag: string) {
  const repository = yield* repositoryOf;
  return yield* ghApiExists(`repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`);
});

/** @hime5 msch.tags.token-env */
const tokenEnv = Config.option(Config.String("GITHUB_APP_TOKEN")).pipe(
  Effect.map(
    Option.match({
      onNone: (): Readonly<Record<string, string>> => ({}),
      onSome: (value): Readonly<Record<string, string>> => ({ GH_TOKEN: value }),
    }),
  ),
);

/** @internal */
export const createTag = Effect.fn(function* createTag({ tag, sha }: Revision) {
  const repository = yield* repositoryOf;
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

const isRelease = (version: string): boolean =>
  version !== UNVERSIONED && semver.valid(version) !== null && semver.prerelease(version) === null;

const publishedVersions = Effect.fn(function* publishedVersions({
  directory,
  manifest,
}: Workspace) {
  if (!goesToNpm(manifest)) {
    return [];
  }
  const versions = yield* npmVersions(directory, manifest.name);
  return pipe(
    versions,
    Arr.filter((version) => isRelease(version) && version !== manifest.version),
  );
});

/** @internal */
export const untaggedVersions = Effect.fn(function* untaggedVersions(workspace: Workspace) {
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

const backfillVersion = Effect.fn(function* backfillVersion(workspace: Workspace, version: string) {
  const { directory, manifest } = workspace;
  const tag = tagOf({ directory, name: manifest.name, version });
  const commit = yield* provenanceCommit({ name: manifest.name, version });
  if (Option.isNone(commit)) {
    yield* Effect.logWarning(`${tag} has no npm provenance, so it stays untagged`);
    return;
  }
  yield* createTag({ tag, sha: commit.value });
});

/** @internal */
export const backfillTags = Effect.fn(function* backfillTags(workspace: Workspace) {
  const versions = yield* untaggedVersions(workspace);
  yield* Effect.forEach(versions, (version) => backfillVersion(workspace, version), {
    concurrency: 1,
    discard: true,
  });
});

/** @internal */
export const behindNpm = Effect.fn(function* behindNpm(workspace: Workspace) {
  const { name, version } = workspace.manifest;
  const published = yield* npmVersions(workspace.directory, name);
  const base = raiseBase(version, published);
  if (base === version) {
    return false;
  }
  yield* Effect.logInfo(
    `${name} ${version} is behind ${base} on npm, so it waits for the release pull request to raise it`,
  );
  return true;
});
