import { writeOutputs } from "@r_masseater/node-repo/actions";
import { run } from "@r_masseater/node-repo/process";
import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  String as Str,
  pipe,
} from "effect";

import { repositoryOf } from "./existence.ts";
import { released, uploadedAssets } from "./github-releases.ts";
import { isRoot, isVersioned, releaseName, tagOf } from "./manifest.ts";
import { untilShown } from "./provenance.ts";
import { createTag, currentRevision, olderRevisions, repositoryTags, tagCommit } from "./tags.ts";
import type { Tags, Workspace } from "./tags.ts";

/** @hime5 msch.release.assets-folder */
const ASSETS = "release-assets";

const assetsIn = Effect.fn(function* assetsIn(directory: string) {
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
        Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(false)),
      ),
  );
  return Arr.sort(files, Order.String);
});

/** @hime5 msch.release.assets-commit */
const assetsCommit = Config.option(Config.String("ASSETS_COMMIT")).pipe(
  Effect.map(Option.filter(Str.isNonEmpty)),
);

const assetsFrom = Effect.fn(function* assetsFrom(directory: string, commit: string) {
  const files = yield* assetsIn(directory);
  const source = yield* assetsCommit;
  if (Option.exists(source, (sha) => sha !== commit)) {
    yield* Effect.logWarning(
      `the assets of ${directory} were not built from ${commit}, which the tag names, so they are not uploaded`,
    );
    return [];
  }
  return files;
});

/** @hime5 msch.release.library-notes */
const LIBRARY_NOTES = ["--latest=false", "--notes", ""];

/** @hime5 msch.release.root-notes */
const ROOT_NOTES = ["--latest", "--generate-notes"];

const notesOf = (directory: string): readonly string[] => {
  if (isRoot(directory)) {
    return ROOT_NOTES;
  }
  return LIBRARY_NOTES;
};

const createRelease = Effect.fn(function* createRelease(
  { directory, manifest }: Workspace,
  files: readonly string[],
) {
  const tag = tagOf({ directory, ...manifest });
  const notes = notesOf(directory);
  const repository = yield* repositoryOf;
  const exists = yield* released(tag);
  if (exists) {
    return;
  }
  yield* run(
    "gh",
    [
      "release",
      "create",
      tag,
      ...files,
      "--repo",
      repository,
      "--verify-tag",
      "--title",
      `${releaseName(manifest)} v${manifest.version}`,
      ...notes,
    ],
    { show: true },
  );
});

const uploadMissing = Effect.fn(function* uploadMissing(tag: string, files: readonly string[]) {
  const path = yield* Path.Path;
  const uploaded = yield* uploadedAssets(tag);
  const missing = pipe(
    files,
    Arr.filter((file) => !Arr.contains(uploaded, path.basename(file))),
  );
  if (Arr.isReadonlyArrayEmpty(missing)) {
    return;
  }
  const repository = yield* repositoryOf;
  yield* run("gh", ["release", "upload", tag, ...missing, "--repo", repository, "--clobber"], {
    show: true,
  });
});

const tagCurrent = Effect.fn(function* tagCurrent(tags: Tags, workspace: Workspace) {
  const tag = tagOf({ directory: workspace.directory, ...workspace.manifest });
  const tagged = yield* tagCommit(tags, tag);
  if (Option.isSome(tagged)) {
    return tagged;
  }
  const revision = yield* untilShown(currentRevision(workspace));
  if (Option.isNone(revision)) {
    yield* Effect.logWarning(
      `npm names no commit of this repository that ${tag} was built from, so it gets no tag and no release`,
    );
    return Option.none();
  }
  yield* createTag(revision.value);
  return Option.some(revision.value.sha);
});

const releaseCurrent = Effect.fn(function* releaseCurrent(workspace: Workspace, commit: string) {
  const { directory, manifest } = workspace;
  const tag = tagOf({ directory, ...manifest });
  yield* writeOutputs({ tag });
  const files = yield* assetsFrom(directory, commit);
  if (isRoot(directory) || Arr.isReadonlyArrayNonEmpty(files)) {
    yield* createRelease(workspace, files);
    yield* uploadMissing(tag, files);
  }
});

const tagOlder = Effect.fn(function* tagOlder(tags: Tags, workspace: Workspace) {
  const older = yield* olderRevisions(tags, workspace);
  yield* Effect.forEach(older, createTag, { concurrency: 1, discard: true });
});

/** @internal */
export const publishRelease = Effect.fn(function* publishRelease(directory: string) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (!isVersioned(manifest)) {
    yield* Effect.logInfo(`${manifest.name} has no version to publish`);
    return;
  }
  const workspace: Workspace = { directory, manifest };
  const tags = yield* repositoryTags();
  const commit = yield* tagCurrent(tags, workspace);
  if (Option.isSome(commit)) {
    yield* releaseCurrent(workspace, commit.value);
  }
  yield* tagOlder(tags, workspace);
});
