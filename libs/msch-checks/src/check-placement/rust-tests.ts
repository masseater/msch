import { rustFileIn } from "@r_masseater/msch-workspace/rust-file";
import { baseName, parent } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { fileProblem } from "./member-sources.ts";

/** @hime5 msch.rust-tests.test-rule */
const TEST_RULE = "colocated-test";

/** @hime5 msch.rust-tests.manifest */
const MANIFEST = "Cargo.toml";

/** @hime5 msch.rust-tests.tests-prefix */
const TESTS_PREFIX = "tests/";

/** @hime5 msch.rust-tests.rust-extension */
const RUST_EXTENSION = ".rs";

/** @hime5 msch.rust-tests.separator */
const SEPARATOR = "/";

/** @hime5 msch.rust-tests.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.rust-tests.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.rust-tests.test-message */
const TEST_MESSAGE =
  "sits in a separate test directory. Put the test next to the code it tests as a #[cfg(test)] module; only a test that replaces the global allocator needs its own binary in tests/.";

const crateDirectories = (listed: readonly string[]): readonly string[] =>
  pipe(
    listed,
    Arr.filter((name) => baseName(name) === MANIFEST),
    Arr.map((name) => parent(name)),
  );

const innerOf = (crate: string, name: string): Option.Option<string> =>
  Option.match(Option.liftPredicate(crate, Str.isNonEmpty), {
    onNone: () => Option.some(name),
    onSome: (directory) => {
      const prefix = `${directory}${SEPARATOR}`;
      return pipe(
        Option.liftPredicate(name, Str.startsWith(prefix)),
        Option.map(Str.slice(prefix.length)),
      );
    },
  });

const isSeparateTest =
  (crates: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      crates,
      Arr.some((crate) =>
        Option.exists(
          innerOf(crate, name),
          (inner) =>
            Str.startsWith(TESTS_PREFIX)(inner) &&
            Str.endsWith(RUST_EXTENSION)(inner) &&
            inner.length > TESTS_PREFIX.length + RUST_EXTENSION.length,
        ),
      ),
    );

export const checkRustTests = Effect.fn(function* checkRustTests(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, EXCLUDED);
  const crates = crateDirectories(listed);
  const tests = pipe(listed, Arr.filter(isSeparateTest(crates)));
  if (!Arr.isReadonlyArrayNonEmpty(tests)) {
    return [];
  }
  const found = yield* Effect.forEach(
    tests,
    (name) =>
      rustFileIn(files.join(root, name)).pipe(
        Effect.map(Option.filter((parsed) => !parsed.replacesAllocator)),
        Effect.map(
          Option.match({
            onNone: () => [],
            onSome: () => [
              fileProblem({ file: files.join(root, name), rule: TEST_RULE, message: TEST_MESSAGE }),
            ],
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
