import { refsCommand } from "@r_masseater/msch-checks/check-references";
import { upstreamCommand } from "@r_masseater/msch-checks/check-upstream-updates";

import { callersCommand } from "#/callers/index.ts";
import { usageCommand } from "#/usage/index.ts";

/**
 * @hime5 msch.network-commands.commands
 * @internal
 */
export const NETWORK_COMMANDS = [
  callersCommand,
  refsCommand,
  upstreamCommand,
  usageCommand,
] as const;
