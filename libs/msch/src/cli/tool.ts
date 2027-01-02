import { TOOL_NAME } from "@r_masseater/msch-vocabulary";
import { defineTool, toolFailed } from "@r_masseater/vpa";
import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./tool-settings.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

const check = ({ root }: { readonly root: string }): Effect.Effect<Outcome, ToolError> =>
  Effect.tryPromise({
    try: () => import("./repository-outcome.ts"),
    catch: toolFailed(TOOL_NAME),
  }).pipe(Effect.flatMap(({ repositoryOutcome }) => repositoryOutcome(root)));

/** @hime5 msch.tool.msch */
const MSCH = defineTool({
  key: "msch",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  takes: "nothing",
  fixes: false,
  check,
});

export const msch = (): typeof MSCH => MSCH;
