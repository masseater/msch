import type { definePreset } from "@r_masseater/vpa-presets";

import { rustLinker } from "./rust-linker.ts";
import { rustTests } from "./rust-tests.ts";

export const rustPresets = (
  usesCargo: boolean,
): Readonly<Record<`local/rust-${string}`, ReturnType<typeof definePreset>>> => {
  if (!usesCargo) {
    return {};
  }
  return { "local/rust-linker": rustLinker, "local/rust-tests": rustTests };
};
