import { expect, layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { FixtureFiles, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Exit, FileSystem, Layer, Option, Path, String as Str, pipe } from "effect";

import { blobAt, textAt } from "./old-files.ts";

/** @hime5 msch.test.old-files.file */
const FILE = "Cargo.lock";

/** @hime5 msch.test.old-files.directory-length */
const DIRECTORY_LENGTH = 2;

/** @hime5 msch.test.old-files.enter-repository */
const enterRepository = Effect.gen(function* enter() {
  const fixtures = yield* FixtureFiles;
  const path = yield* Path.Path;
  const root = yield* fixtures.makeTempDirectory;
  for (const text of ["old", "new"]) {
    yield* fixtures.writeFile(path.join(root, FILE), text);
    yield* fixtures.writeFile(path.join(root, `${text}.txt`), text);
    yield* fixtures.commitAll(root);
    yield* fixtures.commit(root);
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const before = process.cwd();
      process.chdir(root);
      return before;
    }),
    (before) =>
      Effect.sync(() => {
        process.chdir(before);
      }),
  );
});

const removeObject = Effect.fn(function* removeObject(blob: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = Str.takeLeft(DIRECTORY_LENGTH)(blob);
  yield* fs.remove(path.join(".git", "objects", directory, Str.slice(DIRECTORY_LENGTH)(blob)));
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("a file of an old commit", (it) => {
  it.effect("reads as it was then, and as missing where the commit does not hold it", () =>
    Effect.gen(function* read() {
      yield* enterRepository;
      const then = yield* textAt("HEAD~1", FILE);
      const now = yield* textAt("HEAD", FILE);
      const later = yield* textAt("HEAD~1", "new.txt");
      const earlier = yield* textAt("HEAD~1^", FILE);

      expect([then, now, later, earlier]).toStrictEqual([
        Option.some("old"),
        Option.some("new"),
        Option.none(),
        Option.none(),
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("fails when git cannot read it, which a missing file would hide", () =>
    Effect.gen(function* fail() {
      yield* enterRepository;
      const blob = yield* blobAt("HEAD~1", FILE);
      yield* pipe(blob, Option.map(removeObject), Effect.transposeOption);
      const read = yield* Effect.exit(textAt("HEAD~1", FILE));

      expect(Exit.isFailure(read)).toBe(true);
    }).pipe(Effect.scoped),
  );
});
