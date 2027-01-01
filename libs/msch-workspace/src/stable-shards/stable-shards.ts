import { Array as Arr, Effect, Option, pipe } from "effect";
import { relative } from "pathe";
import type { TestSequencer, TestSpecification, Vitest } from "vite-plus/test/node";

import { isInShard } from "./shard.ts";

const sorted = Effect.fn(function* sorted(context: Vitest, files: readonly TestSpecification[]) {
  const { BaseSequencer } = yield* Effect.promise(() => import("vite-plus/test/node"));
  const sequencer = new BaseSequencer(context);
  return yield* Effect.promise(() => sequencer.sort([...files]));
});

class StableShards implements TestSequencer {
  public readonly context: Vitest;

  public constructor(context: Vitest) {
    this.context = context;
  }

  public shard(files: readonly TestSpecification[]): TestSpecification[] {
    const { root, shard } = this.context.config;
    return pipe(
      Option.fromUndefinedOr(shard),
      Option.match({
        onNone: () => [...files],
        onSome: (found) =>
          pipe(
            files,
            Arr.filter(({ moduleId }) => isInShard(found, relative(root, moduleId))),
          ),
      }),
    );
  }

  public sort(files: readonly TestSpecification[]): Promise<TestSpecification[]> {
    return Effect.runPromise(sorted(this.context, files));
  }
}

export const stableShards = (): typeof StableShards => StableShards;
