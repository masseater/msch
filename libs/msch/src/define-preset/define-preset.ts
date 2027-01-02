import { definePreset as presetOf } from "@r_masseater/vpa-presets";

import type { OwnPreset } from "#/vite.d.ts";

export const definePreset = ({ reason, parts }: OwnPreset): ReturnType<typeof presetOf<true>> =>
  presetOf({ reason, parts });
