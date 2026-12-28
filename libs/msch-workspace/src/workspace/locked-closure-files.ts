import { NODE_MODULES_DIRECTORY, PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { CLOSURE_FILE, FINGERPRINT_FILE } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Equal, Option, Random, Record as Rec, Schema, pipe } from "effect";

import { installFingerprint } from "./installed-lockfile.ts";
import { lockedClosures } from "./locked-closures.ts";
import type { LockedClosures } from "./locked-closures.ts";
import { workspaceDirectories } from "./workspace-projects.ts";

/** @hime5 msch.locked-closure-files.root-workspace */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.locked-closure-files.file-concurrency */
const FILE_CONCURRENCY = 16;

/** @hime5 msch.locked-closure-files.whole-install */
const WHOLE_INSTALL = "whole install ";

/** @hime5 msch.locked-closure-files.unfinished-install */
const UNFINISHED_INSTALL = "unfinished install ";

/** @hime5 msch.locked-closure-files.recorded */
const RecordedSchema = Schema.Struct({
  digests: Schema.Record(Schema.String, Schema.String),
  installed: Schema.String,
  isComplete: Schema.Boolean,
});

/** @hime5 msch.locked-closure-files.recorded-json */
const RecordedJson = Schema.fromJsonString(RecordedSchema);

type Recorded = typeof RecordedSchema.Type;

type Digests = Recorded["digests"];

const decodeRecorded = Schema.decodeUnknownOption(RecordedJson);

const recordedIn = Effect.fn(function* recordedIn(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, FINGERPRINT_FILE));
  return pipe(text, Option.flatMap(decodeRecorded));
});

const isHeld = Effect.fn(function* isHeld(file: string, digest: string) {
  const files = yield* RepositoryFiles;
  const found = yield* files.hashFile(file);
  return Option.exists(found, (hash) => hash === digest);
});

const isCurrent = Effect.fn(function* isCurrent(
  root: string,
  { digests, installed, isComplete }: Recorded,
) {
  const files = yield* RepositoryFiles;
  const fingerprint = yield* installFingerprint(root);
  if (!isComplete || !Option.exists(fingerprint, (now) => now === installed)) {
    return false;
  }
  const held = yield* Effect.forEach(
    Rec.toEntries(digests),
    ([workspace, digest]) => isHeld(files.join(root, workspace, CLOSURE_FILE), digest),
    { concurrency: FILE_CONCURRENCY },
  );
  return pipe(held, Arr.every(Boolean));
});

const writeClosure = Effect.fn(function* writeClosure(file: string, text: string) {
  const files = yield* RepositoryFiles;
  const digest = yield* files.hash(text);
  const isWritten = yield* isHeld(file, digest);
  if (!isWritten) {
    yield* files.writeFile(file, text);
  }
  return digest;
});

const removeClosures = Effect.fn(function* removeClosures(
  root: string,
  workspaces: readonly string[],
) {
  const files = yield* RepositoryFiles;
  yield* Effect.forEach(
    workspaces,
    (workspace) => files.removeFile(files.join(root, workspace, CLOSURE_FILE)),
    { concurrency: FILE_CONCURRENCY, discard: true },
  );
});

const writeWithoutClosure = Effect.fn(function* writeWithoutClosure(
  root: string,
  workspaces: readonly string[],
  text: string,
) {
  const files = yield* RepositoryFiles;
  const present = yield* Effect.filter(
    workspaces,
    (workspace) => files.exists(files.join(root, workspace, PACKAGE_JSON_FILE)),
    { concurrency: FILE_CONCURRENCY },
  );
  yield* removeClosures(root, Arr.difference(workspaces, present));
  yield* Effect.forEach(
    present,
    (workspace) => writeClosure(files.join(root, workspace, CLOSURE_FILE), text),
    { concurrency: FILE_CONCURRENCY, discard: true },
  );
});

const withoutInstall = Effect.fn(function* withoutInstall(
  root: string,
  workspaces: readonly string[],
) {
  const files = yield* RepositoryFiles;
  yield* files.removeFile(files.join(root, FINGERPRINT_FILE));
  const isStarted = yield* files.exists(files.join(root, NODE_MODULES_DIRECTORY));
  if (!isStarted) {
    yield* removeClosures(root, workspaces);
    return Option.none<Digests>();
  }
  const unique = yield* Random.nextInt;
  yield* writeWithoutClosure(root, workspaces, `${UNFINISHED_INSTALL}${String(unique)}`);
  return Option.none<Digests>();
});

const writeAll = Effect.fn(function* writeAll(
  root: string,
  installed: string,
  { isComplete, texts }: LockedClosures,
) {
  const files = yield* RepositoryFiles;
  const digests = yield* Effect.all(
    pipe(
      texts,
      Rec.map((text, workspace) => writeClosure(files.join(root, workspace, CLOSURE_FILE), text)),
    ),
    { concurrency: FILE_CONCURRENCY },
  );
  const recorded = yield* Schema.encodeEffect(RecordedJson)({
    digests,
    installed,
    isComplete,
  }).pipe(Effect.orDie);
  yield* files.writeFile(files.join(root, FINGERPRINT_FILE), recorded);
  return Option.some(digests);
});

const settledClosures = (
  root: string,
): Effect.Effect<Option.Option<readonly [string, LockedClosures]>, never, RepositoryFiles> =>
  Effect.gen(function* readSettledClosures() {
    const before = yield* installFingerprint(root);
    const closures = yield* lockedClosures(root);
    const after = yield* installFingerprint(root);
    if (!Equal.equals(before, after)) {
      return yield* settledClosures(root);
    }
    return Option.all([after, closures]);
  });

const rewritten = Effect.fn(function* rewritten(root: string, recorded: readonly string[]) {
  const directories = yield* workspaceDirectories(root);
  const workspaces = Arr.dedupe([ROOT_WORKSPACE, ...directories, ...recorded]);
  const settled = yield* settledClosures(root);
  if (Option.isNone(settled)) {
    return yield* withoutInstall(root, workspaces);
  }
  const [installed, closures] = settled.value;
  const undescribed = Arr.difference(workspaces, Rec.keys(closures.texts));
  yield* writeWithoutClosure(root, undescribed, `${WHOLE_INSTALL}${installed}`);
  return yield* writeAll(root, installed, closures);
});

/** @internal */
export const writeLockedClosures = Effect.fn(function* writeLockedClosures(root: string) {
  const recorded = yield* recordedIn(root);
  if (Option.isNone(recorded)) {
    return yield* rewritten(root, []);
  }
  const { digests } = recorded.value;
  const isWritten = yield* isCurrent(root, recorded.value);
  if (isWritten) {
    return Option.some(digests);
  }
  return yield* rewritten(root, Rec.keys(digests));
});
