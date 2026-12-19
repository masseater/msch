import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, FileSystem, Layer, Option, Path, String as Str } from "effect";

import { pinEditAt, servedPaths } from "./served-actions.ts";

/** @hime5 msch.test.served-actions.layer */
const servicesLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

/** @hime5 msch.test.served-actions.directory */
const DIRECTORY = "libs/msch";

/** @hime5 msch.test.served-actions.pin-file */
const PIN_FILE = `${DIRECTORY}/shared-actions.json`;

/** @hime5 msch.test.served-actions.stale-ref */
const STALE_REF = "0000000000000000000000000000000000000000";

/** @hime5 msch.test.served-actions.reusable */
const REUSABLE = ".github/workflows/publish.yml";

/** @hime5 msch.test.served-actions.own */
const OWN = ".github/workflows/verify.yml";

/** @hime5 msch.test.served-actions.action */
const ACTION = ".github/shared-actions/setup/action.yml";

const pinText = (ref: string): string => `{\n  "ref": "${ref}"\n}\n`;

const write = Effect.fn("write")(function* write(root: string, file: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(root, file);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true });
  yield* fs.writeFileString(target, text);
});

const commit = Effect.fn("commit")(function* commit(root: string, message: string) {
  const files = yield* RepositoryFiles;
  yield* files.gitOutput(root, ["add", "-A"]);
  yield* files.gitOutput(root, [
    "-c",
    "user.name=msch",
    "-c",
    "user.email=msch@example.invalid",
    "commit",
    "-q",
    "-m",
    message,
  ]);
  const head = yield* files.gitOutput(root, ["rev-parse", "HEAD"]);
  return head.pipe(
    Option.getOrElse(() => ""),
    Str.trim,
  );
});

const repository = Effect.fn("repository")(function* repository() {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-served-" });
  yield* files.gitOutput(root, ["init", "-q"]);
  yield* write(root, PIN_FILE, pinText(STALE_REF));
  yield* write(root, ACTION, "name: setup\nruns:\n  using: node24\n  main: setup.ts\n");
  yield* write(root, REUSABLE, "on:\n  workflow_call: {}\njobs: {}\n");
  yield* write(root, OWN, "on:\n  push: {}\njobs: {}\n");
  const since = yield* commit(root, "chore: start");
  return { root, since };
});

layer(servicesLayer)("served actions", (it) => {
  it.effect("serves the shared actions and the reusable workflows only", () =>
    Effect.gen(function* servesReusable() {
      const { root } = yield* repository();
      const served = yield* servedPaths(root);
      deepStrictEqual(served, [".github/shared-actions", REUSABLE]);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps the pin when only an own workflow changed", () =>
    Effect.gen(function* keepsPin() {
      const { root, since } = yield* repository();
      yield* write(root, OWN, "on:\n  push: {}\njobs:\n  a: {}\n");
      const head = yield* commit(root, "ci: own");
      const edit = yield* pinEditAt({ directory: DIRECTORY, since, head }, root);
      deepStrictEqual(edit, Option.none());
    }).pipe(Effect.scoped),
  );

  it.effect("pins the last commit that changed a served file", () =>
    Effect.gen(function* pinsLast() {
      const { root, since } = yield* repository();
      yield* write(root, REUSABLE, "on:\n  workflow_call: {}\njobs:\n  a: {}\n");
      const served = yield* commit(root, "fix(publish): served");
      yield* write(root, OWN, "on:\n  push: {}\njobs:\n  b: {}\n");
      const head = yield* commit(root, "ci: own");
      const edit = yield* pinEditAt({ directory: DIRECTORY, since, head }, root);
      deepStrictEqual(edit, Option.some({ path: PIN_FILE, text: pinText(served) }));
    }).pipe(Effect.scoped),
  );
});
