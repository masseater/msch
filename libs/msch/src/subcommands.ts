import { publishedCommand } from "#/check-published-versions/index.ts";
import { treeShakingCommand } from "#/check-tree-shaking/index.ts";
import { exitsCommand } from "#/check-upstream-exits/index.ts";
import { agentsCommand } from "#/check-with-agents/index.ts";
import { ciCommand, sameValuesCommand } from "#/check-workflows/index.ts";
import { judgeCommand } from "#/judge-documents/index.ts";
import { publishCommand } from "#/publish-workspace/index.ts";
import { entriesCommand } from "#/record-entries/index.ts";
import { changedCommand } from "#/run-changed/index.ts";

import { NETWORK_COMMANDS } from "./network-commands.ts";

/**
 * @hime5 msch.subcommands.all
 * @internal
 */
export const SUBCOMMANDS = [
  agentsCommand,
  changedCommand,
  ciCommand,
  entriesCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  publishedCommand,
  sameValuesCommand,
  treeShakingCommand,
  ...NETWORK_COMMANDS,
] as const;
