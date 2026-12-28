import { SCRIPT_EXTENSIONS as BASE_SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { baseName, segments } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "rolldown/utils";

import { findImpureFixtureReasons } from "./test-fixture-ast.ts";
import { checkTestOnlyScripts, isTestOnlyScript } from "./test-only-scripts.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.test-fixtures.support-rule */
const SUPPORT_RULE: RuleName = "no-test-support";

/** @hime5 msch.test-fixtures.fixture-script-rule */
const FIXTURE_SCRIPT_RULE: RuleName = "no-fixture-script";

/** @hime5 msch.test-fixtures.pure-fixture-rule */
const PURE_FIXTURE_RULE: RuleName = "pure-test-fixture";

/** @hime5 msch.test-fixtures.start */
const START = 0;

/** @hime5 msch.test-fixtures.last */
const LAST = -1;

/** @hime5 msch.test-fixtures.step */
const STEP = 1;

/** @hime5 msch.test-fixtures.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.test-fixtures.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.test-fixtures.script-extensions */
const SCRIPT_EXTENSIONS = new Set<string>([...BASE_SCRIPT_EXTENSIONS, ...JSX_MODULE_EXTENSIONS]);

/** @hime5 msch.test-fixtures.support-infixes */
const SUPPORT_INFIXES: readonly string[] = [".test.support.", ".spec.support."];

/** @hime5 msch.test-fixtures.test-infixes */
const TEST_INFIXES: readonly string[] = [".test.", ".spec."];

/** @hime5 msch.test-fixtures.test-stem-suffixes */
const TEST_STEM_SUFFIXES: readonly string[] = [".test", ".spec"];

/** @hime5 msch.test-fixtures.fixture-infix */
const FIXTURE_INFIX = ".test.fixture.";

/** @hime5 msch.test-fixtures.fixture-suffix */
const FIXTURE_SUFFIX = ".test.fixture.ts";

/** @hime5 msch.test-fixtures.fixtures-segment */
const FIXTURES_SEGMENT = "fixtures";

/** @hime5 msch.test-fixtures.license-files */
const LICENSE_FILES: readonly string[] = [
  "LICENSE",
  "LICENSE.txt",
  "LICENSE.md",
  "COPYING",
  "NOTICE",
];

/** @hime5 msch.test-fixtures.support-message */
const SUPPORT_MESSAGE =
  "uses a banned separated test helper filename. Inline test setup in the test file or give it through setupFiles, keep pure value data in <name>.test.fixture.ts, put a script that a test loads by URL, such as an AudioWorklet, in <name>.test.worklet.ts, or put the setup that tests running under claude-code/testing share in <name>.test.kit.ts.";

/** @hime5 msch.test-fixtures.fixture-script-message */
const FIXTURE_SCRIPT_MESSAGE =
  "is a script inside a fixtures/ directory without a LICENSE file in its fixtures/ subtree. Move pure value data to <name>.test.fixture.ts or back upstream corpora with a LICENSE file.";

/** @hime5 msch.test-fixtures.fixture-extension-message */
const FIXTURE_EXTENSION_MESSAGE =
  "uses a disallowed test fixture extension. Only <name>.test.fixture.ts is permitted for pure value test fixtures.";

const hasInfix = (base: string, infix: string): boolean =>
  Option.exists(
    Str.indexOf(infix)(base),
    (index) => index > START && index + infix.length < base.length,
  );

const isActualTestStem = (stem: string): boolean =>
  pipe(
    TEST_STEM_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(stem)),
  );

const isFixtureFile = (base: string): boolean => hasInfix(base, FIXTURE_INFIX);

const isSeparatedTestScript = (base: string): boolean => {
  const ext = extname(base);
  if (!SCRIPT_EXTENSIONS.has(ext) || isFixtureFile(base) || isTestOnlyScript(base)) {
    return false;
  }
  const hasTestInfix = pipe(
    TEST_INFIXES,
    Arr.some((infix) => hasInfix(base, infix)),
  );
  if (!hasTestInfix) {
    return false;
  }
  const stem = Str.slice(START, base.length - ext.length)(base);
  return !isActualTestStem(stem);
};

const isSupportFile = (base: string): boolean =>
  pipe(
    SUPPORT_INFIXES,
    Arr.some((infix) => hasInfix(base, infix)),
  ) || isSeparatedTestScript(base);

const fixturesSubtreeDirs = (repoRel: string): readonly string[] => {
  const dirSegments = segments(repoRel).slice(START, LAST);
  const fixturesIndex = Arr.findFirstIndex(dirSegments, (segment) => segment === FIXTURES_SEGMENT);
  if (Option.isNone(fixturesIndex)) {
    return [];
  }
  const dirs: string[] = [];
  for (let end = dirSegments.length; end > fixturesIndex.value; end -= STEP) {
    dirs.push(Arr.join(dirSegments.slice(START, end), "/"));
  }
  return dirs;
};

const hasLicenseInDirs = Effect.fn(function* hasLicenseInDirs(
  root: string,
  dirs: readonly string[],
) {
  const files = yield* RepositoryFiles;
  for (const dir of dirs) {
    for (const license of LICENSE_FILES) {
      if (yield* files.exists(files.join(root, dir, license))) {
        return true;
      }
    }
  }
  return false;
});

const pureFixtureProblem = (
  file: string,
  errorCount: number,
  program: unknown,
): Option.Option<Problem> => {
  if (errorCount > START) {
    return Option.some(
      problemInFile(PURE_FIXTURE_RULE)(
        file,
        "could not be parsed as valid TypeScript for a pure test fixture.",
      ),
    );
  }
  const reasons = findImpureFixtureReasons(program);
  if (reasons.length === START) {
    return Option.none<Problem>();
  }
  return Option.some(
    problemInFile(PURE_FIXTURE_RULE)(
      file,
      `must contain only pure value consts and type declarations: ${Arr.join(reasons, "; ")}.`,
    ),
  );
};

const checkPureFixtureContent = Effect.fn(function* checkPureFixtureContent(file: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(file);
  if (Option.isNone(source)) {
    return Option.none<Problem>();
  }
  const parsed = yield* Effect.promise(() => parse(file, source.value, { lang: "ts" }));
  return pureFixtureProblem(file, parsed.errors.length, parsed.program);
});

const checkFixturesDirScript = Effect.fn(function* checkFixturesDirScript(
  root: string,
  repoRel: string,
  file: string,
) {
  if (!SCRIPT_EXTENSIONS.has(extname(repoRel))) {
    return Option.none<Problem>();
  }
  const fixtureDirs = fixturesSubtreeDirs(repoRel);
  if (!Arr.isReadonlyArrayNonEmpty(fixtureDirs)) {
    return Option.none<Problem>();
  }
  const backed = yield* hasLicenseInDirs(root, fixtureDirs);
  if (backed) {
    return Option.none<Problem>();
  }
  return Option.some(problemInFile(FIXTURE_SCRIPT_RULE)(file, FIXTURE_SCRIPT_MESSAGE));
});

const checkFixtureFile = Effect.fn(function* checkFixtureFile(file: string, base: string) {
  if (!isFixtureFile(base)) {
    return Option.none<Problem>();
  }
  if (!Str.endsWith(FIXTURE_SUFFIX)(base)) {
    return Option.some(problemInFile(PURE_FIXTURE_RULE)(file, FIXTURE_EXTENSION_MESSAGE));
  }
  return yield* checkPureFixtureContent(file);
});

const problemIn = Effect.fn(function* problemIn(root: string, repoRel: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, repoRel);
  const base = baseName(repoRel);
  if (isSupportFile(base)) {
    return Option.some(problemInFile(SUPPORT_RULE)(file, SUPPORT_MESSAGE));
  }
  const dirProblem = yield* checkFixturesDirScript(root, repoRel, file);
  if (Option.isSome(dirProblem)) {
    return dirProblem;
  }
  return yield* checkFixtureFile(file, base);
});

/** @internal */
export const checkTestFixtures = Effect.fn(function* checkTestFixtures(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, EXCLUDED);
  const names = pipe(listed, Arr.filter(Str.isNonEmpty));
  const found = yield* Effect.forEach(names, (name) => problemIn(root, name), {
    concurrency: READ_CONCURRENCY,
  });
  const testOnly = yield* checkTestOnlyScripts(root, names);
  return [...Arr.getSomes(found), ...testOnly];
});
