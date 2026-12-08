import { VpToolsError, runVpa } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Effect, Schema, Stdio, Stream } from "effect";

/**
 * Failure count reported when the pinned tools are in place or none are configured.
 * @hime5 msch.tool-checks.no-problems
 */
const NO_PROBLEMS = 0;

/**
 * Failure count added when the pinned tools could not be prepared.
 * @hime5 msch.tool-checks.one-failure
 */
const ONE_FAILURE = 1;

/**
 * Kind of vpa failure meaning the repository configures no tools, which is fine when nothing was
 * asked for.
 * @hime5 msch.tool-checks.no-config
 */
const NO_CONFIG = "config-missing";

/** Prints a message to standard error inside Effect. */
const writeStderr = Effect.fn("writeStderr")(function* writeStderr(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(text).pipe(Stream.run(stdio.stderr()), Effect.orDie);
});

/** Counts a vpa failure as a problem, except a missing tool config when no arguments were given. */
const failuresOf = (
  args: readonly string[],
  kind: string,
  message: string,
): Effect.Effect<number, never, Stdio.Stdio> => {
  if (Arr.isReadonlyArrayEmpty(args) && kind === NO_CONFIG) {
    return Effect.succeed(NO_PROBLEMS);
  }
  return writeStderr(`${message}\n`).pipe(Effect.as(ONE_FAILURE));
};

/**
 * Effect that running vpa returns, whose errors and services the tool check passes on.
 * @internal
 */
export type VpaRun = ReturnType<typeof runVpa>;

/**
 * Runs vpa for the repository and turns a tool failure into a printed message and a failure count.
 * @internal
 */
export const toolChecks = (
  root: string,
  args: readonly string[],
): Effect.Effect<
  number,
  Exclude<Effect.Error<VpaRun>, VpToolsError>,
  Effect.Services<VpaRun> | Stdio.Stdio
> =>
  runVpa(root, args).pipe(
    Effect.as(NO_PROBLEMS),
    Effect.catchIf(Schema.is(VpToolsError), (failure) =>
      failuresOf(args, failure.kind, failure.message),
    ),
  );
