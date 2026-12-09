import { Array as Arr, Deferred, Effect, Schema, pipe } from "effect";

/**
 * @hime5 msch.order.step
 * @internal
 */
export interface Step {
  readonly directory: string;
  readonly needs: readonly string[];
}

/**
 * @hime5 msch.order.outcome
 * @internal
 */
export type Outcome = "succeeded" | "failed" | "skipped";

/**
 * @hime5 msch.order.finished
 * @internal
 */
export interface Finished {
  readonly directory: string;
  readonly outcome: Outcome;
}

/** @hime5 msch.order.slot */
interface Slot extends Step {
  readonly done: Deferred.Deferred<boolean>;
}

const taggedError = Schema.TaggedError;

/** @internal */
export class CircularDependencies extends taggedError<
  CircularDependencies,
  { readonly brand: unique symbol }
>()("CircularDependencies", { message: Schema.String }) {}

const directoriesOf = (steps: readonly Step[]): readonly string[] =>
  pipe(
    steps,
    Arr.map(({ directory }) => directory),
  );

const within =
  (directories: readonly string[]) =>
  (step: Step): Step => ({
    directory: step.directory,
    needs: pipe(
      step.needs,
      Arr.filter((need) => need !== step.directory && Arr.contains(directories, need)),
    ),
  });

const known = (steps: readonly Step[]): readonly Step[] => {
  const keep = within(directoriesOf(steps));
  return pipe(steps, Arr.map(keep));
};

const unordered = (steps: readonly Step[]): readonly string[] => {
  const blocked = pipe(
    steps,
    Arr.filter(({ needs }) => Arr.isReadonlyArrayNonEmpty(needs)),
  );
  if (blocked.length === steps.length) {
    return directoriesOf(steps);
  }
  return unordered(known(blocked));
};

const requireOrder = (steps: readonly Step[]): Effect.Effect<void, CircularDependencies> => {
  const circular = unordered(steps);
  if (Arr.isReadonlyArrayEmpty(circular)) {
    return Effect.void;
  }
  return Effect.fail(
    CircularDependencies.make({
      message: `these workspaces depend on each other, so none can go first: ${Arr.join(circular, ", ")}`,
    }),
  );
};

const outcomeOf = (succeeded: boolean): Outcome => {
  if (succeeded) {
    return "succeeded";
  }
  return "failed";
};

const runWhenReady =
  <Failure, Context>(
    slots: readonly Slot[],
    run: (directory: string) => Effect.Effect<boolean, Failure, Context>,
  ) =>
  ({ directory, needs, done }: Slot): Effect.Effect<Finished, never, Context> =>
    Effect.gen(function* step() {
      const needed = pipe(
        slots,
        Arr.filter((slot) => Arr.contains(needs, slot.directory)),
      );
      const ready = yield* Effect.forEach(needed, (slot) => Deferred.await(slot.done), {
        concurrency: "unbounded",
      });
      if (!pipe(ready, Arr.every(Boolean))) {
        yield* Deferred.succeed(done, false);
        return { directory, outcome: "skipped" } satisfies Finished;
      }
      const succeeded = yield* run(directory).pipe(
        Effect.catchCause((cause) => Effect.logError(cause).pipe(Effect.as(false))),
      );
      yield* Deferred.succeed(done, succeeded);
      return { directory, outcome: outcomeOf(succeeded) } satisfies Finished;
    });

/** @internal */
export const inDependencyOrder = Effect.fn("publish.inDependencyOrder")(function* inDependencyOrder<
  Failure,
  Context,
>(steps: readonly Step[], run: (directory: string) => Effect.Effect<boolean, Failure, Context>) {
  const ordered = known(steps);
  yield* requireOrder(ordered);
  const slots = yield* Effect.forEach(
    ordered,
    (step) => Deferred.make<boolean>().pipe(Effect.map((done): Slot => ({ ...step, done }))),
    { concurrency: "unbounded" },
  );
  return yield* Effect.forEach(slots, runWhenReady(slots, run), { concurrency: "unbounded" });
});
