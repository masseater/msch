import { agentsCommand } from "./agents-command.ts";
import { changedCommand } from "./changed-command.ts";
import { ciCommand } from "./ci-command.ts";
import { exitsCommand } from "./exits-command.ts";
import { judgeCommand } from "./judge-command.ts";
import { NETWORK_COMMANDS } from "./network-commands.ts";
import { publishCommand } from "./publish-command.ts";
import { publishedCommand } from "./published-command.ts";
import { unbumpedCommand } from "./unbumped-command.ts";

/** @internal */
export const SUBCOMMANDS = [
  agentsCommand,
  changedCommand,
  ciCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  publishedCommand,
  unbumpedCommand,
  ...NETWORK_COMMANDS,
] as const;
