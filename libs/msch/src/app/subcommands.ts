import { publishedCommand } from "#/features/check-published-versions/index.ts";
import { exitsCommand } from "#/features/check-upstream-exits/index.ts";
import { agentsCommand } from "#/features/check-with-agents/index.ts";
import { ciCommand } from "#/features/check-workflows/index.ts";
import { judgeCommand } from "#/features/judge-documents/index.ts";
import { publishCommand } from "#/features/publish-workspace/index.ts";
import { entriesCommand } from "#/features/record-entries/index.ts";
import { changedCommand } from "#/features/run-changed/index.ts";

import { NETWORK_COMMANDS } from "./network-commands.ts";

/** @hime5 msch.subcommands.all Every msch subcommand besides the default check, registered on the root command. @internal */
export const SUBCOMMANDS = [
  agentsCommand,
  changedCommand,
  ciCommand,
  entriesCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  publishedCommand,
  ...NETWORK_COMMANDS,
] as const;
