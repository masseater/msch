import { publishedCommand } from "@r_masseater/msch-checks/check-published-versions";
import { treeShakingCommand } from "@r_masseater/msch-checks/check-tree-shaking";
import { entriesCommand } from "@r_masseater/msch-workspace/record-entries";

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
