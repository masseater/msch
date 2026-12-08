import { refsCommand } from "#/features/check-references/index.ts";
import { upstreamCommand } from "#/features/check-upstream-updates/index.ts";

import { callersCommand } from "./callers-command.ts";
import { usageCommand } from "./usage-command.ts";

/** @hime5 msch.network-commands.commands @internal */
export const NETWORK_COMMANDS = [
  callersCommand,
  refsCommand,
  upstreamCommand,
  usageCommand,
] as const;
