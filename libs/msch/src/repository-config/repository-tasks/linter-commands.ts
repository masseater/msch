import { fu4 } from "@r_masseater/fu4";
import { h56m } from "@r_masseater/h56m";
import { hime5 } from "@r_masseater/hime5";
import { treelint } from "@r_masseater/vpa-lintframe/data-files";
import { wism } from "@r_masseater/wism";
import { y8 } from "@r_masseater/y8";

/** @hime5 msch.repository-tasks.linter-command-map */
export const LINTER_COMMANDS = {
  y8: y8().task.command,
  fu4: fu4().task.command,
  wism: wism().task.command,
  h56m: h56m().task.command,
  hime5: hime5().task.command,
  treelint: treelint().task.command,
} as const;
