import { ProblemList, formatProblem } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Runtime, Schema, Stdio, Stream, pipe } from "effect";

/** Alias of the schema tagged error base, used to declare the problems-found error. */
const taggedError = Schema.TaggedError;

/**
 * Problem count of a clean run, above which the command fails.
 * @hime5 msch.output.no-problems
 */
const NO_PROBLEMS = 0;

export class ProblemsFound extends taggedError<ProblemsFound, { readonly brand: unique symbol }>()(
  "ProblemsFound",
  {
    count: Schema.Finite,
  },
) {
  public override readonly [Runtime.errorReported] = false;
}

/**
 * Writes text to standard output through the Stdio service.
 * @internal
 */
export const writeStdout = Effect.fn("writeStdout")(function* writeStdout(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(text).pipe(Stream.run(stdio.stdout()), Effect.orDie);
});

/**
 * Prints each problem as a line with paths relative to the repository root.
 * @internal
 */
export const writeProblems =
  (root: string) =>
  (problems: readonly Problem[]): Effect.Effect<void, never, RepositoryFiles | Stdio.Stdio> =>
    Effect.gen(function* report() {
      const files = yield* RepositoryFiles;
      const format = formatProblem((file) => files.relative(root, file));
      yield* writeStdout(
        pipe(
          problems,
          Arr.map((problem) => `${format(problem)}\n`),
          Arr.join(""),
        ),
      );
    });

/**
 * Prints the problems as a JSON list for machines.
 * @internal
 */
export const writeJsonProblems = Effect.fn("writeJsonProblems")(function* writeJsonProblems(
  problems: readonly Problem[],
) {
  const text = yield* Schema.encodeEffect(Schema.fromJsonString(ProblemList))(problems);
  return yield* writeStdout(text);
});

/**
 * Fails the command when any problem was found, without reporting the error again.
 * @internal
 */
export const failWhenAny = (count: number): Effect.Effect<void, ProblemsFound> => {
  if (count > NO_PROBLEMS) {
    return Effect.fail(ProblemsFound.make({ count }));
  }
  return Effect.void;
};

/**
 * Prints problems as text or JSON, as the caller asks.
 * @internal
 */
export const reportProblems = Effect.fn("reportProblems")(function* reportProblems(
  root: string,
  { problems, json }: { readonly problems: readonly Problem[]; readonly json: boolean },
) {
  if (json) {
    return yield* writeJsonProblems(problems);
  }
  return yield* writeProblems(root)(problems);
});
