import { Array as Arr, Effect } from "effect";

import {
  checkKnownPlugins,
  checkMissingHooks,
  checkProjectExtensions,
} from "#/check-agent-settings/index.ts";
import { checkDocumentedCommands } from "#/check-documented-commands/index.ts";
import { checkLegacyWeb } from "#/check-legacy-web/index.ts";
import { checkLinkedTools } from "#/check-linked-tools/index.ts";
import { checkRestrictedRules, checkTypeExemptions } from "#/check-overrides/index.ts";
import { checkShellScripts } from "#/check-scripts/index.ts";
import { checkVitePlus } from "#/check-vite-plus/index.ts";
import {
  checkCiDrift,
  checkOptionalInputs,
  checkReleasePlease,
  checkSharedInputs,
} from "#/check-workflows/index.ts";

/** @internal */
export const checkToolUse = Effect.fn(function* checkToolUse(root: string) {
  const found = yield* Effect.all(
    [
      checkVitePlus(root),
      checkLinkedTools(root),
      checkMissingHooks(root),
      checkKnownPlugins(root),
      checkProjectExtensions(root),
      checkShellScripts(root),
      checkCiDrift(root),
      checkOptionalInputs(root),
      checkSharedInputs(root),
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
