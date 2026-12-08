import { expect, it } from "@effect/vitest";
import { Array as Arr, Effect, Exit, Ref } from "effect";

import { inDependencyOrder } from "./order.ts";

/** Fake publish step that records which workspaces started. */
interface Recorder {
  readonly started: Ref.Ref<readonly string[]>;
  readonly run: (directory: string) => Effect.Effect<boolean>;
}

/** Creates a fake publish step that fails for the listed workspaces. */
const record = (failing: readonly string[]): Effect.Effect<Recorder> =>
  Effect.gen(function* recorder() {
    const started = yield* Ref.make<readonly string[]>([]);
    const run = (directory: string): Effect.Effect<boolean> =>
      Ref.update(started, Arr.append(directory)).pipe(Effect.as(!Arr.contains(failing, directory)));
    return { started, run };
  });

it.effect("runs a dependency before the workspaces that need it", () =>
  Effect.gen(function* ordered() {
    const { started, run } = yield* record([]);
    const finished = yield* inDependencyOrder(
      [
        { directory: "libs/msch", needs: ["libs/fu4", "libs/wism"] },
        { directory: "libs/wism", needs: ["libs/fu4"] },
        { directory: "libs/fu4", needs: [] },
      ],
      run,
    );

    const ran = yield* Ref.get(started);

    expect(ran).toStrictEqual(["libs/fu4", "libs/wism", "libs/msch"]);
    expect(finished).toStrictEqual([
      { directory: "libs/msch", outcome: "succeeded" },
      { directory: "libs/wism", outcome: "succeeded" },
      { directory: "libs/fu4", outcome: "succeeded" },
    ]);
  }),
);

it.effect("skips the workspaces that need a failed one and runs the rest", () =>
  Effect.gen(function* skipped() {
    const { started, run } = yield* record(["libs/fu4"]);
    const finished = yield* inDependencyOrder(
      [
        { directory: "libs/msch", needs: ["libs/wism"] },
        { directory: "libs/wism", needs: ["libs/fu4"] },
        { directory: "libs/fu4", needs: [] },
        { directory: "libs/y8", needs: [] },
      ],
      run,
    );

    const ran = yield* Ref.get(started);

    expect(ran).not.toContain("libs/msch");
    expect(finished).toStrictEqual([
      { directory: "libs/msch", outcome: "skipped" },
      { directory: "libs/wism", outcome: "skipped" },
      { directory: "libs/fu4", outcome: "failed" },
      { directory: "libs/y8", outcome: "succeeded" },
    ]);
  }),
);

it.effect("ignores a need that is not due", () =>
  Effect.gen(function* notDue() {
    const { run } = yield* record([]);
    const finished = yield* inDependencyOrder(
      [{ directory: "libs/msch", needs: ["libs/fu4"] }],
      run,
    );

    expect(finished).toStrictEqual([{ directory: "libs/msch", outcome: "succeeded" }]);
  }),
);

it.effect("refuses workspaces that need each other", () =>
  Effect.gen(function* circular() {
    const { started, run } = yield* record([]);
    const exit = yield* inDependencyOrder(
      [
        { directory: "libs/a", needs: ["libs/b"] },
        { directory: "libs/b", needs: ["libs/a"] },
        { directory: "libs/c", needs: [] },
      ],
      run,
    ).pipe(Effect.exit);

    const ran = yield* Ref.get(started);

    expect(Exit.isFailure(exit)).toBe(true);
    expect(ran).toStrictEqual([]);
  }),
);
