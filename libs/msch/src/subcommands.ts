import { exitsCommand } from "#/check-upstream-exits/index.ts";
import { agentsCommand } from "#/check-with-agents/index.ts";
import { ciCommand, sameValuesCommand } from "#/check-workflows/index.ts";
import { judgeCommand } from "#/judge-documents/index.ts";
import { publishCommand } from "#/publish-workspace/index.ts";

import { NETWORK_COMMANDS } from "./network-commands.ts";
import { TASK_COMMANDS } from "./task-commands.ts";

/**
 * @hime5 msch.subcommands.all
 * @internal
 */
export const SUBCOMMANDS = [
  agentsCommand,
  ciCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  sameValuesCommand,
  ...NETWORK_COMMANDS,
  ...TASK_COMMANDS,
] as const;
