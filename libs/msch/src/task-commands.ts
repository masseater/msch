import { publishedCommand } from "#/check-published-versions/index.ts";
import { treeShakingCommand } from "#/check-tree-shaking/index.ts";
import { entriesCommand } from "#/record-entries/index.ts";
import { changedCommand } from "#/run-changed/index.ts";
import { verifyCommand } from "#/verify-workspace/index.ts";

import { dependencyRulesCommand } from "./dependency-rules-command.ts";
import { historyCommand } from "./history-command.ts";

/**
 * @hime5 msch.task-commands.commands
 * @internal
 */
export const TASK_COMMANDS = [
  changedCommand,
  dependencyRulesCommand,
  entriesCommand,
  historyCommand,
  publishedCommand,
  treeShakingCommand,
  verifyCommand,
] as const;
