import { callersCommand } from "./callers-command.ts";
import { changedCommand } from "./changed-command.ts";
import { exitsCommand } from "./exits-command.ts";
import { judgeCommand } from "./judge-command.ts";
import { publishCommand } from "./publish-command.ts";
import { publishedCommand } from "./published-command.ts";
import { refsCommand } from "./refs-command.ts";
import { unbumpedCommand } from "./unbumped-command.ts";
import { upstreamCommand } from "./upstream-command.ts";

/** @internal */
export const SUBCOMMANDS = [
  callersCommand,
  changedCommand,
  exitsCommand,
  judgeCommand,
  publishCommand,
  publishedCommand,
  refsCommand,
  unbumpedCommand,
  upstreamCommand,
] as const;
