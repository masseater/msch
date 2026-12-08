import { refsCommand } from "#/features/check-references/index.ts";
import { upstreamCommand } from "#/features/check-upstream-updates/index.ts";

import { callersCommand } from "./callers-command.ts";
import { usageCommand } from "./usage-command.ts";

/**
 * Subcommands that reach the network, such as callers, references, upstream updates and usage,
 * registered together on the CLI.
 * @internal
 * @hime5 msch.network-commands.commands
 */
export const NETWORK_COMMANDS = [
  callersCommand,
  refsCommand,
  upstreamCommand,
  usageCommand,
] as const;
