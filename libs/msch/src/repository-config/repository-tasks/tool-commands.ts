import { fu4 } from "@r_masseater/fu4";
import { h56m } from "@r_masseater/h56m";
import { hime5 } from "@r_masseater/hime5";
import { attw } from "@r_masseater/vpa-attw";
import { commitlint } from "@r_masseater/vpa-commitlint";
import { fallow } from "@r_masseater/vpa-fallow";
import { bannedFiles } from "@r_masseater/vpa-presets";
import { textlint } from "@r_masseater/vpa-textlint";
import { wism } from "@r_masseater/wism";
import { y8 } from "@r_masseater/y8";

/**
 * @hime5 msch.repository-tasks.tool-command-map
 * @internal
 */
export const TOOL_COMMANDS = {
  y8: y8().task.command,
  fu4: fu4().task.command,
  wism: wism().task.command,
  h56m: h56m().task.command,
  hime5: hime5().task.command,
  dependencyRules: "msch task dependency-rules",
  commitlint: commitlint().task.command,
  textlint: textlint().task.command,
  fallow: `FALLOW_TYPE_AWARE_BACKEND=tsrs ${fallow().task.command}`,
  attw: attw().task.command,
  bannedFiles: bannedFiles().task.command,
} as const;
