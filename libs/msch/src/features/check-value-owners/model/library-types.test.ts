import { layer } from "@effect/vitest";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { dependingOn, findingsIn } from "./findings.test.support.ts";

const ignoresUtilityTypesOfTheTypeScriptLib = Effect.gen(
  function* ignoresUtilityTypesOfTheTypeScriptLib() {
    const packageJson = yield* dependingOn();
    const findings = yield* findingsIn({
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'export type Reason = "auth" | "quota";',
          "interface Stalled { reason?: Reason }",
          "declare const reason: Reason;",
          'export const take = (value: NonNullable<Stalled["reason"]>): string => value;',
          "take(reason);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("dependency types of the TypeScript lib", (it) => {
  it.effect(
    "ignores utility types of the TypeScript lib",
    () => ignoresUtilityTypesOfTheTypeScriptLib,
  );
});
