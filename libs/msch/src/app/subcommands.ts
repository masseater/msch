import { publishedCommand } from "#/features/check-published-versions/index.ts";
import { treeShakingCommand } from "#/features/check-tree-shaking/index.ts";
import { exitsCommand } from "#/features/check-upstream-exits/index.ts";
import { agentsCommand } from "#/features/check-with-agents/index.ts";
import { ciCommand } from "#/features/check-workflows/index.ts";
import { judgeCommand } from "#/features/judge-documents/index.ts";
import { publishCommand } from "#/features/publish-workspace/index.ts";
import { entriesCommand } from "#/features/record-entries/index.ts";
import { changedCommand } from "#/features/run-changed/index.ts";

import { NETWORK_COMMANDS } from "./network-commands.ts";

/** @hime5 msch.subcommands.all @internal */
export const SUBCOMMANDS = [
  agentsCommand,
  changedCommand,
  ciCommand,
  entriesCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  publishedCommand,
  treeShakingCommand,
  ...NETWORK_COMMANDS,
] as const;
