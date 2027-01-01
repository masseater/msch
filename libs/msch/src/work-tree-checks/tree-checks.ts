import { checkOracles } from "@r_masseater/msch-checks/check-oracles";
import { checkOverrides } from "@r_masseater/msch-checks/check-overrides";
import { checkPlacement } from "@r_masseater/msch-checks/check-placement";
import { checkWorkspaces } from "@r_masseater/msch-checks/check-repository-layout";
import { checkSources } from "@r_masseater/msch-checks/check-sources";
import { checkPublishedPackages } from "@r_masseater/msch-checks/measure-install-size";
import { checkToolUse } from "@r_masseater/msch-checks/tool-use";
import { Array as Arr, Effect } from "effect";

import { checkBuilds } from "./build-checks.ts";
import { checkSettings } from "./setting-checks.ts";

/** @internal */
export const checkTree: (
  root: string,
) => Effect.Effect<
  Effect.Success<ReturnType<typeof checkSources>>,
  Effect.Error<
    | ReturnType<typeof checkSources>
    | ReturnType<typeof checkOverrides>
    | ReturnType<typeof checkWorkspaces>
    | ReturnType<typeof checkOracles>
    | ReturnType<typeof checkToolUse>
    | ReturnType<typeof checkBuilds>
    | ReturnType<typeof checkSettings>
  >,
  Effect.Services<
    | ReturnType<typeof checkSources>
    | ReturnType<typeof checkOverrides>
    | ReturnType<typeof checkOracles>
    | ReturnType<typeof checkToolUse>
    | ReturnType<typeof checkBuilds>
    | ReturnType<typeof checkSettings>
  >
> = Effect.fn(function* checkTree(root: string) {
  const found = yield* Effect.all(
    [
      checkSources(root),
      checkOverrides(root),
      checkPlacement(root),
      checkPublishedPackages(root),
      checkWorkspaces(root),
      checkOracles(root),
      checkToolUse(root),
      checkBuilds(root),
      checkSettings(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
