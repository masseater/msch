import { Effect, Runtime, Schema, Stdio, Stream } from "effect";

const taggedError = Schema.TaggedError;

export class ProblemsFound extends taggedError<ProblemsFound, { readonly brand: unique symbol }>()(
  "ProblemsFound",
  {
    count: Schema.Finite,
  },
) {
  public override readonly [Runtime.errorReported] = false;
}

/** @internal */
export const writeStdout = Effect.fn("writeStdout")(function* writeStdout(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(text).pipe(Stream.run(stdio.stdout()), Effect.orDie);
});
