import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import {
  nestedValues,
  prefixed,
  propertyValue,
  settingsIn,
  stringsIn,
  workspaceConfigOf,
  workspaceDirectories,
} from "@r_masseater/msch-workspace/workspace";
import { matcher } from "@r_masseater/quinvaro/glob";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { impureFiles } from "./impure-files.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.impure-exceptions.rule */
const RULE: RuleName = "impure-exception";

/** @hime5 msch.impure-exceptions.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.impure-exceptions.no-reason */
const NO_REASON =
  "This exception from msch-lint/plain-function-is-pure gives no reason. Write why these files must change things or fail outside an Effect, or remove the exception.";

/** @hime5 msch.impure-exceptions.glob */
interface ExceptedGlob {
  readonly glob: string;
  readonly files: readonly string[];
  readonly problem: (message: string) => Problem;
}

/** @hime5 msch.impure-exceptions.workspace */
interface WorkspaceExceptions {
  readonly reasonless: readonly Problem[];
  readonly globs: readonly ExceptedGlob[];
}

const exceptionsIn = Effect.fn(function* exceptionsIn(
  root: string,
  listed: readonly string[],
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  return pipe(
    Option.toArray(config),
    Arr.map(({ file, source, program }): WorkspaceExceptions => {
      const problemAt = problemAtIndex(RULE)(file, source);
      const reasons = pipe(
        nestedValues(["msch", "lint"])(program),
        Arr.flatMap((lint) => Option.toArray(propertyValue("impure")(lint))),
        Arr.flatMap(settingsIn),
      );
      return {
        reasonless: pipe(
          reasons,
          Arr.filter(({ name }) => Str.isEmpty(Str.trim(name))),
          Arr.map(({ start }) => problemAt(start, NO_REASON)),
        ),
        globs: pipe(
          reasons,
          Arr.flatMap(({ value }) => stringsIn(value)),
          Arr.map(({ text, start }) => {
            const isCovered = matcher([prefixed(directory)(text)]);
            return {
              glob: text,
              files: pipe(listed, Arr.filter(isCovered)),
              problem: (message) => problemAt(start, message),
            };
          }),
        ),
      };
    }),
  );
});

const globProblem =
  (impure: ReadonlySet<string>) =>
  ({ glob, files, problem }: ExceptedGlob): readonly Problem[] => {
    if (Arr.isReadonlyArrayEmpty(files)) {
      return [problem(`No file matches ${glob}, so this exception covers nothing. Remove it.`)];
    }
    if (
      pipe(
        files,
        Arr.some((file) => impure.has(file)),
      )
    ) {
      return [];
    }
    return [
      problem(
        `No file that matches ${glob} breaks msch-lint/plain-function-is-pure, so this exception only hides a later mistake. Remove it.`,
      ),
    ];
  };

/** @internal */
export const needlessExceptions = Effect.fn(function* needlessExceptions(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(
    directories,
    (directory) => exceptionsIn(root, listed, directory),
    { concurrency: READ_CONCURRENCY },
  ).pipe(Effect.map(Arr.flatten));
  const globs = pipe(
    found,
    Arr.flatMap((exceptions) => exceptions.globs),
  );
  const impure = yield* impureFiles(
    root,
    pipe(
      globs,
      Arr.flatMap((glob) => glob.files),
      Arr.dedupe,
    ),
  );
  return [
    ...pipe(
      found,
      Arr.flatMap(({ reasonless }) => reasonless),
    ),
    ...pipe(globs, Arr.flatMap(globProblem(impure))),
  ];
});
