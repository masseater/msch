import type { Problem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect } from "effect";

import { checkOverrides } from "#/features/check-overrides/index.ts";
import { checkPlacement } from "#/features/check-placement/index.ts";
import { checkWorkspaces } from "#/features/check-repository-layout/index.ts";
import { checkPublishedPackages } from "#/features/measure-install-size/index.ts";

import { checkBuilds } from "./build-checks.ts";
import { checkSources } from "./source-checks.ts";
import { checkToolUse } from "./tool-use.ts";
import { checkTrackedText } from "./tracked-text.ts";

/**
 * Runs every repository check msch performs on a root at once and gathers their problems into one
 * list.
 * @internal
 */
export const checkAll: (
  root: string,
) => Effect.Effect<
  readonly Problem[],
  Effect.Error<
    | ReturnType<typeof checkSources>
    | ReturnType<typeof checkOverrides>
    | ReturnType<typeof checkTrackedText>
    | ReturnType<typeof checkWorkspaces>
    | ReturnType<typeof checkToolUse>
  >,
  Effect.Services<
    | ReturnType<typeof checkSources>
    | ReturnType<typeof checkOverrides>
    | ReturnType<typeof checkTrackedText>
    | ReturnType<typeof checkToolUse>
  >
> = Effect.fn("checkAll")(function* checkAll(root: string) {
  const found = yield* Effect.all(
    [
      checkSources(root),
      checkOverrides(root),
      checkTrackedText(root),
      checkPlacement(root),
      checkPublishedPackages(root),
      checkWorkspaces(root),
      checkToolUse(root),
      checkBuilds(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
