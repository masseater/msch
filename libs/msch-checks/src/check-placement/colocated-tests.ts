import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/kestrion/npm";
import { publicEntriesOf } from "@r_masseater/msch-workspace/package";
import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { parent, segments } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { collectReferences, parseScript } from "./test-references.ts";

type EntryManifest = Parameters<typeof publicEntriesOf>[0]["manifest"];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.colocated-tests.rule */
const RULE: RuleName = "colocated-test";

/** @hime5 msch.colocated-tests.start */
const START = 0;

/** @hime5 msch.colocated-tests.first */
const FIRST = 1;

/** @hime5 msch.colocated-tests.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.colocated-tests.root-subpath */
const ROOT_SUBPATH = ".";

/** @hime5 msch.colocated-tests.script-extensions */
const SCRIPT_EXTENSIONS = new Set(
  Str.split(" ")(".js .jsx .mjs .mjsx .cjs .cjsx .ts .tsx .mts .mtsx .cts .ctsx"),
);

/** @hime5 msch.colocated-tests.separate-test-directories */
const SEPARATE_TEST_DIRECTORIES = new Set(["__tests__", "__mocks__", "test", "tests"]);

/** @hime5 msch.colocated-tests.spec-directories */
const SPEC_DIRECTORIES = new Set(["spec", "specs"]);

/** @hime5 msch.colocated-tests.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.colocated-tests.directory-message */
const DIRECTORY_MESSAGE =
  "sits in a separate test directory. Put each test next to the module it tests, and pure value data only if needed next to the tests as <name>.test.fixture.ts.";

/** @hime5 msch.colocated-tests.sibling-message */
const SIBLING_MESSAGE =
  "refers to nothing in its own directory. Move the test next to the module it tests and import that module, or a pure value fixture beside it, with ./<name>.";

/** @hime5 msch.colocated-tests.test-file */
type TestFile = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file"> & {
  readonly name: string;
  readonly base: string;
  readonly directory: string;
};

/** @hime5 msch.colocated-tests.context */
interface Context {
  readonly root: string;
  readonly packages: readonly string[];
}

const hasScriptSuffix = (name: string, suffix: string): boolean => {
  const extension = extname(name);
  return (
    SCRIPT_EXTENSIONS.has(extension) &&
    Str.endsWith(suffix)(Str.slice(START, -extension.length)(name))
  );
};

const problemFor = (test: TestFile, message: string): Problem => ({
  file: test.file,
  line: FIRST,
  column: FIRST,
  rule: RULE,
  message: `${test.base} ${message}`,
});

const ownSpecifiers = Effect.fn(function* ownSpecifiers(context: Context, test: TestFile) {
  const files = yield* RepositoryFiles;
  const byLength = Order.mapInput(Order.Number, (directory: string) => directory.length);
  const owners = pipe(
    context.packages,
    Arr.filter((dir) => Str.startsWith(dir)(test.name)),
  );
  const owner = Arr.last(Arr.sort(owners, byLength));
  if (Option.isNone(owner)) {
    return [];
  }
  const text = yield* files.readFile(files.join(context.root, owner.value, PACKAGE_JSON_FILE));
  const join = (target: string): string => files.join(context.root, owner.value, target);
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.flatMap((manifest: EntryManifest) =>
      Option.map(Option.fromUndefinedOr(manifest.name), (name) =>
        pipe(
          publicEntriesOf({ manifest, join, packEntries: [] }),
          Arr.filter(({ source }) => files.dirname(source) === test.directory),
          Arr.map(({ label }) => Str.replace(ROOT_SUBPATH, name)(label)),
        ),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );
});

const hasNonTestSibling = (siblings: readonly string[]): boolean =>
  pipe(
    siblings,
    Arr.some((name) => !hasScriptSuffix(name, ".test")),
  );

const matchesOwnSpecifiers = Effect.fn(function* matchesOwnSpecifiers(
  context: Context,
  test: TestFile,
  specifiers: readonly string[],
) {
  if (Arr.isReadonlyArrayEmpty(specifiers)) {
    return false;
  }
  const own = yield* ownSpecifiers(context, test);
  return pipe(
    specifiers,
    Arr.some((specifier) => pipe(own, Arr.contains(specifier))),
  );
});

const refersIn = Effect.fn(function* refersIn(context: Context, test: TestFile) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(test.file);
  if (Option.isNone(source)) {
    return true;
  }
  const parsed = yield* Effect.promise(() => parseScript(test.file, source.value));
  const { siblings, specifiers } = collectReferences(parsed.program);
  if (hasNonTestSibling(siblings)) {
    return true;
  }
  return yield* matchesOwnSpecifiers(context, test, specifiers);
});

const inSeparateTestDirectory = (name: string): boolean => {
  const directory = parent(name);
  if (Str.isEmpty(directory)) {
    return false;
  }
  const parts = segments(directory);
  return (
    pipe(
      parts,
      Arr.some((segment) => SEPARATE_TEST_DIRECTORIES.has(segment)),
    ) ||
    (pipe(
      parts,
      Arr.some((segment) => SPEC_DIRECTORIES.has(segment)),
    ) &&
      hasScriptSuffix(name, ".spec"))
  );
};

const problemIn = Effect.fn(function* problemIn(context: Context, test: TestFile) {
  if (inSeparateTestDirectory(test.name)) {
    return Option.some(problemFor(test, DIRECTORY_MESSAGE));
  }
  if (!hasScriptSuffix(test.name, ".test")) {
    return Option.none<Problem>();
  }
  const refers = yield* refersIn(context, test);
  if (refers) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(test, SIBLING_MESSAGE));
});

/** @internal */
export const checkColocatedTests = Effect.fn(function* checkColocatedTests(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, EXCLUDED);
  const names = pipe(listed, Arr.filter(Str.isNonEmpty));
  const context: Context = {
    root,
    packages: pipe(
      names,
      Arr.filter((name) => files.basename(name) === PACKAGE_JSON_FILE),
      Arr.map((name) => Str.slice(START, -PACKAGE_JSON_FILE.length)(name)),
    ),
  };
  const tests = pipe(
    names,
    Arr.filter((name) => SCRIPT_EXTENSIONS.has(extname(name))),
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
