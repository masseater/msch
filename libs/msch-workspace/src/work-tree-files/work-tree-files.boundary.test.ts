import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Option, Record as Rec, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { withWorkTreeFiles } from "./work-tree-files.ts";

/** @hime5 msch.test.work-tree-files.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.work-tree-files.kinds */
const KINDS = ["absent", "file", "changed", "link", "directory"] as const;

type Kind = (typeof KINDS)[number];

/** @hime5 msch.test.work-tree-files.staged-kinds */
const STAGED_KINDS: readonly Kind[] = ["absent", "file", "link"];

/** @hime5 msch.test.work-tree-files.areas */
const AREAS = ["plain", "ignored", "generated", "vendored"] as const;

/** @hime5 msch.test.work-tree-files.places */
interface Place {
  readonly name: string;
  readonly staged: Kind;
  readonly present: Kind;
}

/** @hime5 msch.test.work-tree-files.all-places */
const PLACES: readonly Place[] = pipe(
  AREAS,
  Arr.flatMap((area) =>
    pipe(
      STAGED_KINDS,
      Arr.flatMap((staged) =>
        pipe(
          KINDS,
          Arr.map((present) => ({ name: `${area}/${staged}-${present}.txt`, staged, present })),
        ),
      ),
    ),
  ),
);

/** @hime5 msch.test.work-tree-files.rules */
const RULES: Readonly<Record<string, string>> = {
  ".gitignore": "/ignored/\n",
  ".gitattributes": "/generated/** linguist-generated\n/vendored/** linguist-vendored\n",
};

const put = Effect.fn(function* put(file: string, kind: Kind) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* files.removeFile(file);
  const writes: Readonly<Record<Kind, Effect.Effect<void>>> = {
    absent: Effect.void,
    file: fixtures.writeFile(file, "a\n"),
    changed: fixtures.writeFile(file, "b\n"),
    link: fixtures.symlink("target", file),
    directory: fixtures.writeFile(files.join(file, "inner.txt"), "a\n"),
  };
  return yield* writes[kind];
});

const putAll = Effect.fn(function* putAll(root: string, kindOf: (place: Place) => Kind) {
  const files = yield* RepositoryFiles;
  yield* Effect.forEach(PLACES, (place) => put(files.join(root, place.name), kindOf(place)), {
    concurrency: 1,
    discard: true,
  });
});

const stage = Effect.fn(function* stage(root: string, options: readonly string[] = []) {
  const files = yield* RepositoryFiles;
  const staged = yield* files.gitOutput(root, ["add", "-A", ...options]);
  return Option.getOrThrow(staged);
});

const listingsIn = Effect.fn(function* listingsIn(root: string) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.all(
    {
      listed: files.listedFiles(root),
      owned: files.ownedFiles(root),
      matching: files.matchingFiles(root, ["plain/", "*directory*"]),
      matchingBelow: files.matchingFiles(files.join(root, "plain"), ["*absent*"]),
      tracked: files.trackedFiles(root, ["plain/", "ignored/"]),
      generated: files.generatedFiles(root),
      linked: files.linkedFiles(root),
    },
    { concurrency: "unbounded" },
  );
  return pipe(
    found,
    Rec.map((names) => Arr.sort(names, Str.Order)),
  );
});

/** @hime5 msch.test.work-tree-files.every-place */
const everyPlace = Effect.gen(function* everyPlace() {
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith(RULES);
  yield* putAll(root, ({ staged }) => staged);
  yield* stage(root, ["--force"]);
  yield* fixtures.commit(root);
  yield* putAll(root, ({ present }) => present);
  return root;
});

/** @hime5 msch.test.work-tree-files.answers-as-if-staged */
const answersAsIfEverythingWereStaged = Effect.gen(function* answersAsIfEverythingWereStaged() {
  const root = yield* everyPlace;
  const before = yield* withWorkTreeFiles(root, listingsIn(root));
  yield* stage(root);
  const after = yield* listingsIn(root);

  expect(before).toStrictEqual(after);
  expect(Rec.values(after)).not.toContainEqual([]);
});

layer(Layer.mergeAll(fixtureLayer, platformLayer))("work tree files", (it) => {
  it.effect(
    "answers every listing as Git does once everything is staged",
    () => answersAsIfEverythingWereStaged,
    TIMEOUT,
  );
});
