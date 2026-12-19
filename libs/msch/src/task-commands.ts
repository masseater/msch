import { publishedCommand } from "#/check-published-versions/index.ts";
import { treeShakingCommand } from "#/check-tree-shaking/index.ts";
import { entriesCommand } from "#/record-entries/index.ts";
import { changedCommand } from "#/run-changed/index.ts";
import { verifyCommand } from "#/verify-workspace/index.ts";

/**
 * @hime5 msch.task-commands.commands
 * @internal
 */
export const TASK_COMMANDS = [
  changedCommand,
  entriesCommand,
  publishedCommand,
  treeShakingCommand,
  verifyCommand,
] as const;
