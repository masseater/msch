import { mustSucceed, succeeds, writeOutputs } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Config, Effect, FileSystem, Option, Order, Path, pipe } from "effect";

import { goesToNpm, isRoot, isVersioned, releaseName, tagOf } from "./manifest.ts";
import { releasedWithAssets } from "./plan.ts";
import { provenanceCommit } from "./provenance.ts";
import { backfillTags, createTag, tagged } from "./tags.ts";

/**
 * Folder in a workspace whose files are uploaded to its GitHub Release.
 * @hime5 msch.release.assets-folder
 */
const ASSETS = "release-assets";

/**
 * Commit a release tag points at: the commit npm provenance records for an npm package, otherwise
 * the commit being built.
 */
const revisionOf = Effect.fn("publish.revision")(function* revisionOf(
  manifest: VersionedPackageJson,
) {
  const head = yield* Config.String("GITHUB_SHA");
  if (!goesToNpm(manifest)) {
    return head;
  }
  const published = yield* provenanceCommit(manifest);
  return Option.getOrElse(published, () => head);
});

/** Creates the release tag on its commit unless the tag already exists. */
const tagRevision = Effect.fn("publish.tag")(function* tagRevision(
  tag: string,
  manifest: VersionedPackageJson,
) {
  if (yield* tagged(tag)) {
    return;
  }
  const sha = yield* revisionOf(manifest);
  yield* createTag({ tag, sha });
});

/** Lists the files under a workspace's release asset folder in a stable order. */
const assetsIn = Effect.fn("publish.assets")(function* assetsIn(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(directory, ASSETS);
  if (!(yield* fileSystem.exists(folder))) {
    return [];
  }
  const names = yield* fileSystem.readDirectory(folder, { recursive: true });
  const files = yield* Effect.filter(
    pipe(
      names,
      Arr.map((name) => path.join(folder, name)),
    ),
    (file) =>
      fileSystem.stat(file).pipe(
        Effect.map(({ type }) => type === "File"),
        Effect.orElseSucceed(() => false),
      ),
  );
  return Arr.sort(files, Order.String);
});

/**
 * gh release options for a library, which never becomes the latest release and has empty notes.
 * @hime5 msch.release.library-notes
 */
const LIBRARY_NOTES = ["--latest=false", "--notes", ""];

/**
 * gh release options for the repository root, which becomes the latest release with generated
 * notes.
 * @hime5 msch.release.root-notes
 */
const ROOT_NOTES = ["--latest", "--generate-notes"];

/** Picks release note options by whether the workspace is the repository root. */
const notesOf = (directory: string): readonly string[] => {
  if (isRoot(directory)) {
    return ROOT_NOTES;
  }
  return LIBRARY_NOTES;
};

/** Workspace and its manifest that a GitHub Release is made for. */
interface Release {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/** Creates the GitHub Release for a workspace's tag unless one already exists. */
const createRelease = Effect.fn("publish.createRelease")(function* createRelease({
  directory,
  manifest,
}: Release) {
  const tag = tagOf({ directory, ...manifest });
  const notes = notesOf(directory);
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const exists = yield* succeeds({
    command: "gh",
    args: ["release", "view", tag, "--repo", repository],
  });
  if (exists) {
    return;
  }
  yield* mustSucceed({
    command: "gh",
    args: [
      "release",
      "create",
      tag,
      "--repo",
      repository,
      "--verify-tag",
      "--title",
      `${releaseName(manifest)} v${manifest.version}`,
      ...notes,
    ],
  });
});

/**
 * Uploads a workspace's release assets to its GitHub Release when it has some and they are not
 * already attached.
 */
const uploadAssets = Effect.fn("publish.uploadAssets")(function* uploadAssets({
  directory,
  manifest,
}: Release) {
  const tag = tagOf({ directory, ...manifest });
  const files = yield* assetsIn(directory);
  if (Arr.isReadonlyArrayEmpty(files) || (yield* releasedWithAssets(tag))) {
    return;
  }
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  yield* createRelease({ directory, manifest });
  yield* mustSucceed({
    command: "gh",
    args: ["release", "upload", tag, ...files, "--repo", repository, "--clobber"],
  });
});

/**
 * Tags a versioned workspace, backfills earlier tags, and creates or fills its GitHub Release.
 * @internal
 */
export const publishRelease = Effect.fn("publish.release")(function* publishRelease(
  directory: string,
) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (!isVersioned(manifest)) {
    yield* Effect.logInfo(`${manifest.name} has no version to publish`);
    return;
  }
  const tag = tagOf({ directory, ...manifest });
  yield* Effect.andThen(tagRevision(tag, manifest), backfillTags({ directory, manifest }));
  yield* writeOutputs({ tag });
  if (isRoot(directory)) {
    yield* createRelease({ directory, manifest });
  }
  yield* uploadAssets({ directory, manifest });
});
