import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.any-owner */
export const anyOwner = definePreset({
  reason: "持ち主の名前に頼らず、誰が入れても動くパッケージとして公開する",
});
