import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, pipe } from "effect";

/** @hime5 msch.presets.japanese-prose */
export const japaneseProse = definePreset({
  reason: "日本語の文書は、である調の自然な文で書く",
  parts: {
    textlint: () =>
      pipe(
        Effect.promise(() => import("#/repository-text/index.ts")),
        Effect.map(({ TEXTLINT }) => TEXTLINT),
        Effect.runPromise,
      ),
    bannedFiles: { files: ["**/.textlintrc", "**/.textlintrc.*", "**/.textlintignore"] },
  },
});
