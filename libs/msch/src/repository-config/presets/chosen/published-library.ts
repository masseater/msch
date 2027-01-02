import { definePreset } from "@r_masseater/vpa-presets";
import { Schema } from "effect";

/** @hime5 msch.presets.published-library */
export const publishedLibrary = definePreset({
  reason: "npm に公開するパッケージは、入れたときの大きさに上限を置く",
  parameters: Schema.Struct({ installSize: Schema.Unknown }),
  parts: () => ({}),
});
