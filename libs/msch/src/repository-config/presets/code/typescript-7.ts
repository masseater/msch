import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.typescript-7 */
export const typescript7 = definePreset({
  reason: "型は TypeScript 7 で、lint と一緒に調べる",
  parts: { lint: { options: { typeAware: true, typeCheck: true } } },
});
