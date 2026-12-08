import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { loadLanguage, readTree } from "#/shared/lib/tree-sitter.ts";

import { fileProblem } from "./member-sources.ts";
import { readRustFile } from "./rust-syntax.ts";

/** @hime5 msch.rust-tests.test-rule Finding name shared with other languages for tests that are not next to the code they test. */
const TEST_RULE = "colocated-test";

/** @hime5 msch.rust-tests.grammar Tree-sitter grammar loaded to parse Rust integration test files. */
const GRAMMAR = "rust";

/** @hime5 msch.rust-tests.manifest Matches a crate manifest path so its directory can be taken as a crate root. */
const MANIFEST = /(?:^|\/)Cargo\.toml$/u;

/** @hime5 msch.rust-tests.separate-test Matches a Rust source in a crate's tests directory, relative to that crate. */
const SEPARATE_TEST = /^tests\/.+\.rs$/u;

/** @hime5 msch.rust-tests.separator Path delimiter appended to a crate directory to strip it from file paths. */
const SEPARATOR = "/";

/** @hime5 msch.rust-tests.read-concurrency How many test files are read and parsed at once. */
const READ_CONCURRENCY = 64;

/** @hime5 msch.rust-tests.excluded Git pathspecs that skip vendored and generated files when listing the repository. */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.rust-tests.test-message Explanation telling the author to move a tests-directory file into a cfg(test) module, except for allocator tests. */
const TEST_MESSAGE =
  "sits in a separate test directory. Put the test next to the code it tests as a #[cfg(test)] module; only a test that replaces the global allocator needs its own binary in tests/.";

const crateDirectories = (listed: readonly string[]): readonly string[] =>
  pipe(
    listed,
    Arr.filter((name) => MANIFEST.test(name)),
    Arr.map((name) => Str.replace(MANIFEST, "")(name)),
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
        Option.exists(innerOf(crate, name), (inner) => SEPARATE_TEST.test(inner)),
      ),
    );

export const checkRustTests = Effect.fn("checkRustTests")(function* checkRustTests(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, EXCLUDED);
  const crates = crateDirectories(listed);
  const tests = pipe(listed, Arr.filter(isSeparateTest(crates)));
  if (!Arr.isReadonlyArrayNonEmpty(tests)) {
    return [];
  }
  const language = yield* loadLanguage(GRAMMAR).pipe(Effect.orDie);
  const found = yield* Effect.forEach(
    tests,
    (name) =>
      files.readFile(files.join(root, name)).pipe(
        Effect.map(Option.flatMap((source) => readTree({ language, source, read: readRustFile }))),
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
