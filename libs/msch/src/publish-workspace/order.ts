import { Array as Arr, Effect, Schema, pipe } from "effect";

/**
 * @hime5 msch.order.step
 * @internal
 */
export interface Step {
  readonly directory: string;
  readonly needs: readonly string[];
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

const collectWaves = (
  steps: readonly Step[],
): Effect.Effect<readonly (readonly string[])[], CircularDependencies> => {
  if (Arr.isReadonlyArrayEmpty(steps)) {
    return Effect.succeed([]);
  }
  const ready = pipe(
    steps,
    Arr.filter(({ needs }) => Arr.isReadonlyArrayEmpty(needs)),
  );
  if (Arr.isReadonlyArrayEmpty(ready)) {
    const names = Arr.join(directoriesOf(steps), ", ");
    return Effect.fail(
      CircularDependencies.make({
        message: `these workspaces depend on each other, so none can go first: ${names}`,
      }),
    );
  }
  const blocked = pipe(
    steps,
    Arr.filter(({ needs }) => Arr.isReadonlyArrayNonEmpty(needs)),
  );
  return collectWaves(known(blocked)).pipe(Effect.map((rest) => [directoriesOf(ready), ...rest]));
};

/** @internal */
export const wavesOf = Effect.fn("publish.wavesOf")(function* wavesOf(steps: readonly Step[]) {
  return yield* collectWaves(known(steps));
});
