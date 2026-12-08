import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Result, pipe } from "effect";

import { fileProblem } from "./member-sources.ts";

/**
 * File name a workspace's description is read from.
 * @hime5 msch.readme-file.name
 */
const README_FILE = "README.md";

/** A workspace description file that was found, with its path and text. */
interface Readme {
  readonly file: string;
  readonly source: string;
}

/**
 * Reads a workspace's README, or yields a finding with the given rule and message when it is
 * absent.
 */
export const readReadme = Effect.fn("readReadme")(function* readReadme({
  root,
  directory,
  rule,
  missingMessage,
}: Readonly<{ root: string; directory: string; rule: RuleName; missingMessage: string }>) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, README_FILE);
  const text = yield* files.readFile(file);
  return pipe(
    text,
    Option.match({
      onNone: (): Result.Result<Readme, Problem> =>
        Result.fail(fileProblem({ file, rule, message: missingMessage })),
      onSome: (source): Result.Result<Readme, Problem> => Result.succeed({ file, source }),
    }),
  );
});
