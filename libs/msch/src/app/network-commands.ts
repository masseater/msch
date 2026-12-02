import { callersCommand } from "./callers-command.ts";
import { refsCommand } from "./refs-command.ts";
import { upstreamCommand } from "./upstream-command.ts";
import { usageCommand } from "./usage-command.ts";

/** @internal */
export const NETWORK_COMMANDS = [
  callersCommand,
  refsCommand,
  upstreamCommand,
  usageCommand,
] as const;
