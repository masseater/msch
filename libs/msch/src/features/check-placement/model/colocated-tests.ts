import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { publicEntriesOf } from "#/shared/package/index.ts";
import type { EntryManifest } from "#/shared/package/index.ts";

/**
 * Name under which tests kept away from the module they test are reported.
 * @hime5 msch.colocated-tests.rule
 */
const RULE: RuleName = "colocated-test";

/**
 * Line and column findings point at, since a misplaced test is reported for the whole file.
 * @hime5 msch.colocated-tests.first
 */
const FIRST = 1;

/**
 * How many test files are read at once while checking where they sit.
 * @hime5 msch.colocated-tests.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Export subpath standing for the package root, replaced by the package name to build an import
 * specifier.
 * @hime5 msch.colocated-tests.root-subpath
 */
const ROOT_SUBPATH = ".";

/**
 * Capture group holding the sibling file a test names through a relative path or
 * import.meta.dirname.
 * @hime5 msch.colocated-tests.name-group
 */
const NAME_GROUP = "name";

/**
 * Capture group holding the bare module specifier a test imports or mocks.
 * @hime5 msch.colocated-tests.specifier-group
 */
const SPECIFIER_GROUP = "specifier";

/**
 * Extensions of JavaScript and TypeScript files, the only files considered as tests.
 * @hime5 msch.colocated-tests.script
 */
const SCRIPT = /\.[cm]?[jt]sx?$/u;

/**
 * Suffix that marks a file as a colocated Vitest test.
 * @hime5 msch.colocated-tests.test-file
 */
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/u;

/**
 * Trailing package manifest name stripped from a path to get its package directory.
 * @hime5 msch.colocated-tests.manifest-name
 */
const MANIFEST_NAME = /package\.json$/u;

/**
 * Folders such as __tests__, __mocks__ and tests that hold tests apart from their modules, which
 * the rule forbids.
 * @hime5 msch.colocated-tests.separate-test-directory
 */
const SEPARATE_TEST_DIRECTORY = /(?:^|\/)(?:__tests__|__mocks__|tests?)\//u;

/**
 * Folders named spec or specs, forbidden when they hold spec files.
 * @hime5 msch.colocated-tests.spec-directory
 */
const SPEC_DIRECTORY = /(?:^|\/)specs?\//u;

/**
 * Suffix of spec files, which count as misplaced tests inside a spec folder.
 * @hime5 msch.colocated-tests.spec-file
 */
const SPEC_FILE = /\.spec\.[cm]?[jt]sx?$/u;

/**
 * Pattern that finds a test naming a file of its own folder through a ./ path.
 * @hime5 msch.colocated-tests.relative-reference
 */
const RELATIVE_REFERENCE = /["'`]\.\/(?<name>[^/"'`]+)/gu;

/**
 * Pattern that finds a test joining import.meta.dirname with a file of its own folder.
 * @hime5 msch.colocated-tests.dirname-reference
 */
const DIRNAME_REFERENCE = /import\.meta\.dirname\s*,\s*["'](?<name>[^/"']+)["']/gu;

/**
 * Pattern that finds the bare package specifiers a test imports or mocks, to see whether one
 * resolves into its own folder.
 * @hime5 msch.colocated-tests.module-specifier
 */
const MODULE_SPECIFIER =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\bvi\.mock\(\s*)["'](?<specifier>[^"'.#][^"']*)["']/gu;

/**
 * Pathspecs that leave vendored and generated files out of the test placement check.
 * @hime5 msch.colocated-tests.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/**
 * Advice given for a test kept in a separate test folder: move it next to the module it covers.
 * @hime5 msch.colocated-tests.directory-message
 */
const DIRECTORY_MESSAGE =
  "sits in a separate test directory. Put each test next to the module it tests, and test-only helpers next to the tests as <name>.test.support.ts.";

/**
 * Advice given for a test that touches nothing in its own folder, so it sits away from what it
 * tests.
 * @hime5 msch.colocated-tests.sibling-message
 */
const SIBLING_MESSAGE =
  "refers to nothing in its own directory. Move the test next to the module it tests and import that module, or a helper beside it, with ./<name>.";

/** A candidate test as listed in the repository, with its absolute path, base name and folder. */
interface TestFile {
  readonly name: string;
  readonly base: string;
  readonly file: string;
  readonly directory: string;
}

/** Repository root and package directories that every placement check of a test needs. */
interface Context {
  readonly root: string;
  readonly packages: readonly string[];
}

/**
 * Path helpers and the folder of a test, used to find the package entries that live in that folder.
 */
interface Beside {
  readonly join: (target: string) => string;
  readonly dirname: (file: string) => string;
  readonly directory: string;
}

/**
 * Orders package directories from shortest to longest so the deepest owner of a file comes last.
 */
const byLength = Order.mapInput(Order.Number, (directory: string) => directory.length);

/** Builds a finding at the start of a test file with the given advice. */
const problemFor = (test: TestFile, message: string): Problem => ({
  file: test.file,
  line: FIRST,
  column: FIRST,
  rule: RULE,
  message: `${test.base} ${message}`,
});

/** Collects one named capture from every match of a pattern in a source. */
const groupsOf = (source: string, pattern: RegExp, group: string): readonly string[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(pattern)(source)),
    Arr.map((match) =>
      pipe(
        Option.fromUndefinedOr(match.groups),
        Option.flatMap((groups) => Option.fromUndefinedOr(groups[group])),
      ),
    ),
    Arr.getSomes,
  );

/** Tells whether a test refers by path to a non-test file of its own folder. */
const namesSibling = (source: string): boolean =>
  pipe(
    [
      ...groupsOf(source, RELATIVE_REFERENCE, NAME_GROUP),
      ...groupsOf(source, DIRNAME_REFERENCE, NAME_GROUP),
    ],
    Arr.some((name) => !TEST_FILE.test(name)),
  );

/** Finds the innermost package whose directory holds a file. */
const ownerOf = (packages: readonly string[], name: string): Option.Option<string> => {
  const owners = pipe(
    packages,
    Arr.filter((directory) => Str.startsWith(directory)(name)),
  );
  return Arr.last(Arr.sort(owners, byLength));
};

/**
 * Lists the import specifiers of a package's public entries whose sources live in a given folder.
 */
const specifiersBeside =
  ({ join, dirname, directory }: Beside) =>
  (manifest: EntryManifest): readonly string[] =>
    pipe(
      Option.fromUndefinedOr(manifest.name),
      Option.map((name) =>
        pipe(
          publicEntriesOf({ manifest, join, packEntries: [] }),
          Arr.filter(({ source }) => dirname(source) === directory),
          Arr.map(({ label }) => Str.replace(ROOT_SUBPATH, name)(label)),
        ),
      ),
      Option.getOrElse((): readonly string[] => []),
    );

/**
 * Reads the owning package manifest of a test and lists the specifiers that import modules beside
 * the test.
 */
const ownSpecifiers = Effect.fn("ownSpecifiers")(function* ownSpecifiers(
  context: Context,
  test: TestFile,
) {
  const files = yield* RepositoryFiles;
  const owner = ownerOf(context.packages, test.name);
  if (Option.isNone(owner)) {
    return [];
  }
  const text = yield* files.readFile(files.join(context.root, owner.value, PACKAGE_JSON_FILE));
  const join = (target: string): string => files.join(context.root, owner.value, target);
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.map(specifiersBeside({ join, dirname: files.dirname, directory: test.directory })),
    Option.getOrElse((): readonly string[] => []),
  );
});

/**
 * Decides whether a test uses something from its own folder, by path or through its package's
 * public specifiers.
 */
const refersToOwnDirectory = Effect.fn("refersToOwnDirectory")(function* refersToOwnDirectory(
  context: Context,
  test: TestFile,
  source: string,
) {
  if (namesSibling(source)) {
    return true;
  }
  const specifiers = groupsOf(source, MODULE_SPECIFIER, SPECIFIER_GROUP);
  if (Arr.isReadonlyArrayEmpty(specifiers)) {
    return false;
  }
  const own = yield* ownSpecifiers(context, test);
  return pipe(
    specifiers,
    Arr.some((specifier) => pipe(own, Arr.contains(specifier))),
  );
});

/**
 * Reads a test file and decides whether it uses its own folder, treating an unreadable file as
 * fine.
 */
const refersIn = Effect.fn("refersIn")(function* refersIn(context: Context, test: TestFile) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(test.file);
  if (Option.isNone(source)) {
    return true;
  }
  return yield* refersToOwnDirectory(context, test, source.value);
});

/** Tells whether a path lies in a dedicated tests or spec folder instead of next to its module. */
const inSeparateTestDirectory = (name: string): boolean =>
  SEPARATE_TEST_DIRECTORY.test(name) || (SPEC_DIRECTORY.test(name) && SPEC_FILE.test(name));

/** Reports a test that sits in a separate test folder or refers to nothing beside it. */
const problemIn = Effect.fn("problemIn")(function* problemIn(context: Context, test: TestFile) {
  if (inSeparateTestDirectory(test.name)) {
    return Option.some(problemFor(test, DIRECTORY_MESSAGE));
  }
  if (!TEST_FILE.test(test.name)) {
    return Option.none<Problem>();
  }
  const refers = yield* refersIn(context, test);
  if (refers) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(test, SIBLING_MESSAGE));
});

/**
 * Checks every script in a repository so that tests sit next to the modules they test.
 * @internal
 */
export const checkColocatedTests = Effect.fn("checkColocatedTests")(function* checkColocatedTests(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, EXCLUDED);
  const names = pipe(listed, Arr.filter(Str.isNonEmpty));
  const context: Context = {
    root,
    packages: pipe(
      names,
      Arr.filter((name) => files.basename(name) === PACKAGE_JSON_FILE),
      Arr.map(Str.replace(MANIFEST_NAME, "")),
    ),
  };
  const tests = pipe(
    names,
    Arr.filter((name) => SCRIPT.test(name)),
    Arr.map((name): TestFile => {
      const file = files.join(root, name);
      return { name, base: files.basename(name), file, directory: files.dirname(file) };
    }),
  );
  const found = yield* Effect.forEach(tests, (test) => problemIn(context, test), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
