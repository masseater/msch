import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, pipe } from "effect";

/** @hime5 msch.presets.one-place */
export const onePlace = definePreset({
  reason: "同じ値と型は 1 か所だけに書く",
  parts: {
    hime5: () =>
      pipe(
        Effect.promise(() => import("@r_masseater/hime5-rules")),
        Effect.map(({ recommended }) => recommended()),
        Effect.runPromise,
      ),
  },
});
