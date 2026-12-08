import { VpToolsError, runVpa } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Effect, Schema, Stdio, Stream } from "effect";

/** @hime5 msch.tool-checks.no-problems Failure count reported when the pinned tools are in place or none are configured. */
const NO_PROBLEMS = 0;

/** @hime5 msch.tool-checks.one-failure Failure count added when the pinned tools could not be prepared. */
const ONE_FAILURE = 1;

/** @hime5 msch.tool-checks.no-config Kind of vpa failure meaning the repository configures no tools, which is fine when nothing was asked for. */
const NO_CONFIG = "config-missing";

const writeStderr = Effect.fn("writeStderr")(function* writeStderr(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(text).pipe(Stream.run(stdio.stderr()), Effect.orDie);
});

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

/** @internal */
export type VpaRun = ReturnType<typeof runVpa>;

/** @internal */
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
