import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Result, pipe } from "effect";

import { fileProblem } from "#/check-placement/member-sources.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.readme-file.name */
const README_FILE = "README.md";

/** @hime5 msch.readme-file.readme */
interface Readme {
  readonly file: string;
  readonly source: string;
}

export const readReadme = Effect.fn(function* readReadme({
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
