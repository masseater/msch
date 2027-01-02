import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { rootsOf } from "./verify-plan.ts";
import type { Plan, Slice } from "./verify-plan.ts";

/** @hime5 msch.verify-refusals.start */
const START = 0;

/** @hime5 msch.verify-refusals.unsharded */
const UNSHARDED = 1;

/** @hime5 msch.verify-refusals.step */
const STEP = 1;

/** @hime5 msch.verify-refusals.shown-characters */
const SHOWN_CHARACTERS = 500;

const taggedError = Schema.TaggedError;

/** @internal */
export class NothingVerified extends taggedError<
  NothingVerified,
  { readonly brand: unique symbol }
>()("NothingVerified", { message: Schema.String }) {}

const refused = (reason: string): Effect.Effect<never, NothingVerified> =>
  Effect.fail(NothingVerified.make({ message: `no task ran: ${reason}` }));

export const withoutPlan = (
  task: string,
  printed: string,
): Effect.Effect<never, NothingVerified> => {
  const shown = pipe(printed, Str.slice(START, SHOWN_CHARACTERS));
  return refused(
    `vp run --dry-run --json ${task} printed something else than a run plan. What vite.config.ts loads must not print to stdout. It printed:\n${shown}`,
  );
};

export const planWithTasks = (plan: Plan, task: string): Effect.Effect<Plan, NothingVerified> =>
  Option.match(Rec.get(plan, task), {
    onNone: () => refused(`the workspace root has no task ${task} to run from here`),
    onSome: ({ runs }) => {
      if (runs) {
        return refused(`${task} is a command, not a list of tasks. Run it with vp run ${task}`);
      }
      if (Arr.isReadonlyArrayEmpty(rootsOf(plan, task))) {
        return refused(`${task} depends on no task that has a command`);
      }
      return Effect.succeed(plan);
    },
  });

export const sliceOf = (
  shard: Option.Option<number>,
  count: number,
): Effect.Effect<Option.Option<Slice>, NothingVerified> => {
  if (count <= UNSHARDED) {
    return Effect.succeedNone;
  }
  return pipe(
    shard,
    Option.filter((index) => index >= START && index < count),
    Option.match({
      onNone: () =>
        refused(
          `with --shards ${String(count)}, --shard must be a number from 0 to ${String(count - STEP)}`,
        ),
      onSome: (index) => Effect.succeedSome<Slice>({ index, count }),
    }),
  );
};
