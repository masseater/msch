import {
  PACKAGE_JSON_FILE,
  SCRIPT_EXTENSIONS as BASE_SCRIPT_EXTENSIONS,
  TEST_FILE_MARKER,
} from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import type { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { publishedProjects } from "@r_masseater/msch-workspace/workspace";
import { hasExtension, withoutExtension } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.published-tests.rule */
const RULE: RuleName = "published-tests";

/** @hime5 msch.published-tests.file-start */
const FILE_START = 1;

const SCRIPT_EXTENSIONS = new Set([...BASE_SCRIPT_EXTENSIONS, ...JSX_MODULE_EXTENSIONS]);

/** @hime5 msch.published-tests.message */
const MESSAGE =
  "belongs to a package published to npm that has no tests. Write tests for what the package offers before publishing it.";

const isTestFile = (file: string): boolean =>
  hasExtension(SCRIPT_EXTENSIONS)(file) && Str.endsWith(TEST_FILE_MARKER)(withoutExtension(file));

const testedIn =
  (listed: readonly string[]) =>
  (prefix: string): boolean =>
    pipe(
      listed,
      Arr.some((file) => Str.startsWith(prefix)(file) && isTestFile(file)),
    );

const problemFor = Effect.fn(function* problemFor(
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
export const checkPublishedTests = Effect.fn(function* checkPublishedTests(root: string) {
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
