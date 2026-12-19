import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Layer, Option, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { ACTIONS_REF } from "./shared-actions.ts";

/** @hime5 msch.test.shared-actions.actions-directory */
const SHARED_ACTIONS = ".github/shared-actions";

/** @hime5 msch.test.shared-actions.workflows-directory */
const WORKFLOWS = ".github/workflows";

/** @hime5 msch.test.shared-actions.shared-code-entry */
const SHARED_CODE = "shared";

/** @hime5 msch.test.shared-actions.reusable-trigger */
const REUSABLE = "workflow_call:";

/** @hime5 msch.test.shared-actions.read-concurrency */
const READ_CONCURRENCY = 8;

const fetchPinned = Effect.fn("fetchPinned")(function* fetchPinned(root: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.gitOutput(root, ["cat-file", "-e", `${ACTIONS_REF}^{commit}`]);
  if (Option.isSome(present)) {
    return;
  }
  const handle = yield* ChildProcess.make("git", ["fetch", "--depth=1", "origin", ACTIONS_REF], {
    cwd: root,
    stdin: "ignore",
  });
  yield* handle.exitCode;
});

const actionFiles = (names: readonly string[]): readonly string[] =>
  pipe(
    names,
    Arr.filter((name) => name !== SHARED_CODE),
    Arr.map((name) => `${SHARED_ACTIONS}/${name}/action.yml`),
  );

const servedFiles = Effect.fn("servedFiles")(function* servedFiles(root: string) {
  const files = yield* RepositoryFiles;
  const actions = yield* files.readDirectory(files.join(root, SHARED_ACTIONS));
  const workflows = yield* files.readDirectory(files.join(root, WORKFLOWS));
  const workflowFiles = pipe(
    workflows,
    Arr.map((name) => `${WORKFLOWS}/${name}`),
  );
  const sources = yield* Effect.forEach(
    workflowFiles,
    (name) => files.readFile(files.join(root, name)),
    { concurrency: READ_CONCURRENCY },
  );
  const reusable = pipe(
    Arr.zip(workflowFiles, sources),
    Arr.filter(([, source]) => Option.exists(source, Str.includes(REUSABLE))),
    Arr.map(([name]) => name),
  );
  return [...actionFiles(actions), ...reusable];
});

/** @hime5 msch.test.shared-actions.missing-at-pinned-commit */
const missingAtPinnedCommit = Effect.gen(function* missingAtPinnedCommit() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(import.meta.dirname, "../../../..");
  yield* fetchPinned(root).pipe(Effect.scoped, Effect.ignore);
  const served = yield* servedFiles(root);
  const pinned = yield* Effect.forEach(
    served,
    (name) => files.readAtRevision(root, ACTIONS_REF, name),
    { concurrency: READ_CONCURRENCY },
  );
  const missing = pipe(
    Arr.zip(served, pinned),
    Arr.filter(([, source]) => Option.isNone(source)),
    Arr.map(([name]) => name),
  );

  expect(missing).toStrictEqual([]);
});

/** @hime5 msch.test.shared-actions.test-layer */
const testLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

layer(testLayer)("the commit msch pins callers to", (it) => {
  it.effect(
    "holds every shared action and reusable workflow this repository serves",
    () => missingAtPinnedCommit,
  );
});
