import { Array as Arr, Effect } from "effect";

import { checkConcepts } from "#/check-concepts/index.ts";
import { checkOracles } from "#/check-oracles/index.ts";
import { checkOverrides } from "#/check-overrides/index.ts";
import { checkPlacement } from "#/check-placement/index.ts";
import { checkWorkspaces } from "#/check-repository-layout/index.ts";
import { checkPublishedPackages } from "#/measure-install-size/index.ts";

import { checkBuilds } from "./build-checks.ts";
import { checkToolUse } from "./tool-use.ts";
import { checkTrackedText } from "./tracked-text.ts";

/** @internal */
export const checkAll: (
  root: string,
) => Effect.Effect<
  Effect.Success<ReturnType<typeof checkConcepts>>,
  Effect.Error<
    | ReturnType<typeof checkConcepts>
    | ReturnType<typeof checkOverrides>
    | ReturnType<typeof checkTrackedText>
    | ReturnType<typeof checkWorkspaces>
    | ReturnType<typeof checkOracles>
    | ReturnType<typeof checkToolUse>
  >,
  Effect.Services<
    | ReturnType<typeof checkConcepts>
    | ReturnType<typeof checkOverrides>
    | ReturnType<typeof checkTrackedText>
    | ReturnType<typeof checkOracles>
    | ReturnType<typeof checkToolUse>
  >
> = Effect.fn("checkAll")(function* checkAll(root: string) {
  const found = yield* Effect.all(
    [
      checkConcepts(root),
      checkOverrides(root),
      checkTrackedText(root),
      checkPlacement(root),
      checkPublishedPackages(root),
      checkWorkspaces(root),
      checkOracles(root),
      checkToolUse(root),
      checkBuilds(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
