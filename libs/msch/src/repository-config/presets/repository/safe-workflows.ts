import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, pipe } from "effect";

/** @hime5 msch.presets.safe-workflows */
export const safeWorkflows = definePreset({
  reason: "ワークフローは、権限と外のアクションを絞って書く",
  parts: {
    fu4: () =>
      pipe(
        Effect.promise(() => import("@r_masseater/msch-checks/guard-workflows")),
        Effect.map(({ fu4Of }) => fu4Of()),
        Effect.runPromise,
      ),
  },
});
