import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";
import { Argument, Command } from "effect/cli";

import { failWhenAny, writeProblems } from "#/output.ts";

const sameValues = Effect.fn("sameValues")(function* sameValues(input: {
  readonly checkouts: readonly string[];
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const checkouts = pipe(
    input.checkouts,
    Arr.map((checkout) => files.resolve(checkout)),
  );
  const { checkSameValues } = yield* Effect.promise(() => import("./same-values.ts"));
  const found = yield* checkSameValues(checkouts);
  const problems = sortProblems(found);
  yield* writeProblems(root)(problems);
  return yield* failWhenAny(problems.length);
});

/**
 * @hime5 msch.same-values-command.command
 * @internal
 */
export const sameValuesCommand = Command.make(
  "same-values",
  {
    checkouts: Argument.String("checkout").pipe(
      Argument.withDescription("The checkouts of the repositories that use msch"),
      Argument.variadic({ min: 2 }),
    ),
  },
  sameValues,
).pipe(
  Command.withDescription(
    "Reports shared action and workflow inputs and repositoryConfig options that every checkout sets to the same literal",
  ),
);
