import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { loadLanguage, readTree } from "#/shared/lib/tree-sitter.ts";

import { fileProblem } from "./member-sources.ts";
import { readRustFile } from "./rust-syntax.ts";

/**
 * Finding name shared with other languages for tests that are not next to the code they test.
 * @hime5 msch.rust-tests.test-rule
 */
const TEST_RULE = "colocated-test";

/**
 * Tree-sitter grammar loaded to parse Rust integration test files.
 * @hime5 msch.rust-tests.grammar
 */
const GRAMMAR = "rust";

/**
 * Matches a crate manifest path so its directory can be taken as a crate root.
 * @hime5 msch.rust-tests.manifest
 */
const MANIFEST = /(?:^|\/)Cargo\.toml$/u;

/**
 * Matches a Rust source in a crate's tests directory, relative to that crate.
 * @hime5 msch.rust-tests.separate-test
 */
const SEPARATE_TEST = /^tests\/.+\.rs$/u;

/**
 * Path delimiter appended to a crate directory to strip it from file paths.
 * @hime5 msch.rust-tests.separator
 */
const SEPARATOR = "/";

/**
 * How many test files are read and parsed at once.
 * @hime5 msch.rust-tests.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Git pathspecs that skip vendored and generated files when listing the repository.
 * @hime5 msch.rust-tests.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/**
 * Explanation telling the author to move a tests-directory file into a cfg(test) module, except for
 * allocator tests.
 * @hime5 msch.rust-tests.test-message
 */
const TEST_MESSAGE =
  "sits in a separate test directory. Put the test next to the code it tests as a #[cfg(test)] module; only a test that replaces the global allocator needs its own binary in tests/.";

/** Derives each crate's directory from the Cargo.toml paths in the listing. */
const crateDirectories = (listed: readonly string[]): readonly string[] =>
  pipe(
    listed,
    Arr.filter((name) => MANIFEST.test(name)),
    Arr.map((name) => Str.replace(MANIFEST, "")(name)),
  );

/** Gives a path relative to a crate directory, or nothing when the file lies outside that crate. */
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

/** Tells whether a file is an integration test under some crate's tests directory. */
const isSeparateTest =
  (crates: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      crates,
      Arr.some((crate) =>
        Option.exists(innerOf(crate, name), (inner) => SEPARATE_TEST.test(inner)),
      ),
    );

/**
 * Reports Rust integration tests that could be colocated, sparing those that swap the global
 * allocator.
 */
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
