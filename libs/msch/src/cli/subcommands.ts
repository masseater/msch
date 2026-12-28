import { exitsCommand } from "@r_masseater/msch-checks/check-upstream-exits";
import { sameValuesCommand } from "@r_masseater/msch-checks/check-workflows";
import { publishCommand } from "@r_masseater/msch-release/publish-workspace";

import { ciCommand } from "#/ci-command/index.ts";
import { judgeCommand } from "#/judge-documents/index.ts";

import { NETWORK_COMMANDS } from "./network-commands.ts";
import { TASK_COMMANDS } from "./task-commands.ts";

/**
 * @hime5 msch.subcommands.all
 * @internal
 */
export const SUBCOMMANDS = [
  ciCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  sameValuesCommand,
  ...NETWORK_COMMANDS,
  ...TASK_COMMANDS,
] as const;
