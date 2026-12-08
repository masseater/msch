import { mustSucceed, succeeds, writeOutputs } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Config, Effect, FileSystem, Option, Order, Path, pipe } from "effect";

import { goesToNpm, isRoot, isVersioned, releaseName, tagOf } from "./manifest.ts";
import { releasedWithAssets } from "./plan.ts";
import { provenanceCommit } from "./provenance.ts";
import { backfillTags, createTag, tagged } from "./tags.ts";

/** @hime5 msch.release.assets-folder Folder in a workspace whose files are uploaded to its GitHub Release. */
const ASSETS = "release-assets";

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

/** @hime5 msch.release.library-notes gh release options for a library, which never becomes the latest release and has empty notes. */
const LIBRARY_NOTES = ["--latest=false", "--notes", ""];

/** @hime5 msch.release.root-notes gh release options for the repository root, which becomes the latest release with generated notes. */
const ROOT_NOTES = ["--latest", "--generate-notes"];

const notesOf = (directory: string): readonly string[] => {
  if (isRoot(directory)) {
    return ROOT_NOTES;
  }
  return LIBRARY_NOTES;
};

interface Release {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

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

/** @internal */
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
