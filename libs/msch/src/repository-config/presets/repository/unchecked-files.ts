import { exempt } from "@r_masseater/msch-vocabulary";
import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.unchecked-files */
export const uncheckedFiles = definePreset({
  reason: "生成した物、外から写した物、検査の入力は、直す場所が別にあるので検査しない",
  except: {
    "*": {
      lint: { ignorePatterns: exempt },
      fmt: { ignorePatterns: exempt },
      bannedFiles: { files: exempt },
    },
  },
});
