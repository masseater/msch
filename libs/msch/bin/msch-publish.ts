#!/usr/bin/env node
import { Effect, Option, Schema, Stdio } from "effect";

import { runCli } from "#/app/runtime.ts";
import {
  checkChangedCompat,
  checkCompat,
  checkConsumers,
  dispatchPending,
  planOf,
  publishRelease,
  publishToNpm,
  writeCompatPlan,
  writePlan,
} from "#/features/publish-workspace/index.ts";

const Arguments = Schema.Tuple([
  Schema.Literals(["dispatch", "plan", "npm", "release", "compat", "compat-plan", "consumers"]),
  Schema.String,
]);

const ChangedArguments = Schema.TupleWithRest(Schema.Tuple([Schema.Literal("compat-changed")]), [
  Schema.String,
]);

const taggedError = Schema.TaggedError;

class UsageError extends taggedError<UsageError, { readonly brand: unique symbol }>()(
  "UsageError",
  { message: Schema.String },
) {}

const USAGE =
  "usage: msch-publish <plan|npm|release|compat|compat-plan|consumers> <workspace directory> | msch-publish dispatch <ref> | msch-publish compat-changed [workspace directory...]";

const steps = {
  dispatch: dispatchPending,
  plan: Effect.fn("plan")(function* plan(directory: string) {
    return yield* planOf(directory).pipe(Effect.flatMap(writePlan));
  }),
  npm: publishToNpm,
  release: publishRelease,
  compat: checkCompat,
  consumers: Effect.fn("consumers")(function* consumers(directory: string) {
    return yield* checkConsumers([directory]);
  }),
  "compat-plan": Effect.fn("compat-plan")(function* compatPlan() {
    return yield* writeCompatPlan();
  }),
};

const publish = Effect.gen(function* publish() {
  const stdio = yield* Stdio.Stdio;
  const args = yield* stdio.args;
  const changed = Schema.decodeUnknownOption(ChangedArguments)(args);
  if (Option.isSome(changed)) {
    const [, ...directories] = changed.value;
    return yield* checkChangedCompat(directories);
  }
  const [step, directory] = yield* Schema.decodeUnknownEffect(Arguments)(args).pipe(
    Effect.mapError(() => UsageError.make({ message: USAGE })),
  );
  return yield* steps[step](directory);
});

runCli("msch-publish")(publish);
