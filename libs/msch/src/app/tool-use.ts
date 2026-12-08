import { Array as Arr, Effect } from "effect";

import {
  checkKnownPlugins,
  checkMissingHooks,
  checkProjectExtensions,
} from "#/features/check-agent-settings/index.ts";
import { checkDocumentedCommands } from "#/features/check-documented-commands/index.ts";
import { checkLegacyWeb } from "#/features/check-legacy-web/index.ts";
import { checkRestrictedRules, checkTypeExemptions } from "#/features/check-overrides/index.ts";
import { checkSessionStartPaths, checkShellScripts } from "#/features/check-scripts/index.ts";
import { checkVitePlus } from "#/features/check-vite-plus/index.ts";
import {
  checkCiDrift,
  checkOptionalInputs,
  checkReleasePlease,
} from "#/features/check-workflows/index.ts";

/**
 * Runs the checks on how the repository uses its tools, covering agent settings, scripts,
 * workflows, Vite+ setup and lint overrides, and merges their problems.
 * @internal
 */
export const checkToolUse = Effect.fn("checkToolUse")(function* checkToolUse(root: string) {
  const found = yield* Effect.all(
    [
      checkVitePlus(root),
      checkMissingHooks(root),
      checkKnownPlugins(root),
      checkProjectExtensions(root),
      checkShellScripts(root),
      checkSessionStartPaths(root),
      checkCiDrift(root),
      checkOptionalInputs(root),
      checkReleasePlease(root),
      checkRestrictedRules(root),
      checkTypeExemptions(root),
      checkLegacyWeb(root),
      checkDocumentedCommands(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
