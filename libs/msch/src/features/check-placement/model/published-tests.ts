import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { publishedProjects } from "#/shared/workspace/index.ts";
import type { WorkspaceProject } from "#/shared/workspace/index.ts";

/** @hime5 msch.published-tests.rule Name under which npm packages without any tests are reported. */
const RULE: RuleName = "published-tests";

/** @hime5 msch.published-tests.file-start Line and column findings point at in the package manifest. */
const FILE_START = 1;

/** @hime5 msch.published-tests.test-file Suffix of a Vitest test file, whose presence shows a package is tested. */
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/u;

/** @hime5 msch.published-tests.message Advice given for a package published to npm that has no tests. */
const MESSAGE =
  "belongs to a package published to npm that has no tests. Write tests for what the package offers before publishing it.";

const testedIn =
  (listed: readonly string[]) =>
  (prefix: string): boolean =>
    pipe(
      listed,
      Arr.some((file) => Str.startsWith(prefix)(file) && TEST_FILE.test(file)),
    );

const problemFor = Effect.fn("problemFor")(function* problemFor(
  root: string,
  listed: readonly string[],
  { directory }: WorkspaceProject,
) {
  const files = yield* RepositoryFiles;
  const absolute = files.join(root, directory);
  const prefix = `${absolute}/`;
  if (testedIn(listed)(prefix)) {
    return Option.none<Problem>();
  }
  return Option.some<Problem>({
    file: files.join(absolute, PACKAGE_JSON_FILE),
    line: FILE_START,
    column: FILE_START,
    rule: RULE,
    message: MESSAGE,
  });
});

/** @internal */
export const checkPublishedTests = Effect.fn("checkPublishedTests")(function* checkPublishedTests(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const projects = yield* publishedProjects(root);
  const listed = yield* files.listedFiles(root);
  const absolute = pipe(
    listed,
    Arr.map((file) => files.join(root, file)),
  );
  const found = yield* Effect.forEach(projects, (project) => problemFor(root, absolute, project), {
    concurrency: 1,
  });
  return Arr.getSomes(found);
});
