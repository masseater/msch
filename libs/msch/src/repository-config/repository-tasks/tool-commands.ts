import { attw } from "@r_masseater/vpa-attw";
import { commitlint } from "@r_masseater/vpa-commitlint";
import { fallow } from "@r_masseater/vpa-fallow";
import { bannedFiles } from "@r_masseater/vpa-presets";
import { textlint } from "@r_masseater/vpa-textlint";

import { LINTER_COMMANDS } from "./linter-commands.ts";

/**
 * @hime5 msch.repository-tasks.tool-command-map
 * @internal
 */
export const TOOL_COMMANDS = {
  ...LINTER_COMMANDS,
  commitlint: commitlint().task.command,
  textlint: textlint().task.command,
  fallow: `FALLOW_TYPE_AWARE_BACKEND=tsrs ${fallow().task.command}`,
  attw: attw().task.command,
  bannedFiles: bannedFiles().task.command,
} as const;
