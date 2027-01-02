import type { fu4 } from "@r_masseater/fu4";
import type { h56m } from "@r_masseater/h56m";
import type { hime5 } from "@r_masseater/hime5";
import type { treelint } from "@r_masseater/vpa-lintframe/data-files";
import type { textlint } from "@r_masseater/vpa-textlint";
import type { wism } from "@r_masseater/wism";
import type { y8 } from "@r_masseater/y8";

export interface LinterSettings {
  readonly fu4?: ReturnType<typeof fu4>["settings"]["Encoded"];
  readonly h56m?: ReturnType<typeof h56m>["settings"]["Encoded"];
  readonly hime5?: ReturnType<typeof hime5>["settings"]["Type"];
  readonly textlint?: ReturnType<typeof textlint>["settings"]["Encoded"];
  readonly treelint?: ReturnType<typeof treelint>["settings"]["Encoded"];
  readonly wism?: ReturnType<typeof wism>["settings"]["Encoded"];
  readonly y8?: ReturnType<typeof y8>["settings"]["Encoded"];
}
