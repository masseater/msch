import { Array as Arr, Deferred, Effect, Schema, pipe } from "effect";

/**
 * A workspace to publish and the workspaces it needs published first.
 * @internal
 */
export interface Step {
  readonly directory: string;
  readonly needs: readonly string[];
}

/**
 * How publishing a workspace ended: succeeded, failed, or skipped because a needed workspace did
 * not succeed.
 * @internal
 */
export type Outcome = "succeeded" | "failed" | "skipped";

/**
 * A workspace together with how its publish ended.
 * @internal
 */
export interface Finished {
  readonly directory: string;
  readonly outcome: Outcome;
}

/** A publish step with a signal that resolves once it finishes, so dependents can wait on it. */
interface Slot extends Step {
  readonly done: Deferred.Deferred<boolean>;
}

/** Constructor of tagged error classes, aliased so the error class can extend it. */
const taggedError = Schema.TaggedError;

/** @internal */
export class CircularDependencies extends taggedError<
  CircularDependencies,
  { readonly brand: unique symbol }
>()("CircularDependencies", { message: Schema.String }) {}

/** Directories of a list of publish steps. */
const directoriesOf = (steps: readonly Step[]): readonly string[] =>
  pipe(
    steps,
    Arr.map(({ directory }) => directory),
  );

/** Drops needs that point at the step itself or at workspaces outside the publish. */
const within =
  (directories: readonly string[]) =>
  (step: Step): Step => ({
    directory: step.directory,
    needs: pipe(
      step.needs,
      Arr.filter((need) => need !== step.directory && Arr.contains(directories, need)),
    ),
  });

/** Keeps only the needs of each step that name another workspace in the same publish. */
const known = (steps: readonly Step[]): readonly Step[] => {
  const keep = within(directoriesOf(steps));
  return pipe(steps, Arr.map(keep));
};

/** Directories caught in a dependency cycle, found by peeling off steps with no remaining needs. */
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

/** Fails when publish steps depend on each other in a cycle, naming the workspaces involved. */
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

/** Outcome for a publish run that did or did not succeed. */
const outcomeOf = (succeeded: boolean): Outcome => {
  if (succeeded) {
    return "succeeded";
  }
  return "failed";
};

/**
 * Waits for a step's needed workspaces, then publishes it, or skips it when any of them did not
 * succeed.
 */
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

/**
 * Publishes workspaces concurrently, each after the workspaces it needs, and reports how each
 * ended.
 * @internal
 */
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
