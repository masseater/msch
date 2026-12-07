import { refsCommand } from "#/features/check-references/index.ts";
import { upstreamCommand } from "#/features/check-upstream-updates/index.ts";

import { callersCommand } from "./callers-command.ts";
import { usageCommand } from "./usage-command.ts";

/** @internal */
export const NETWORK_COMMANDS = [
  callersCommand,
  refsCommand,
  upstreamCommand,
  usageCommand,
] as const;
