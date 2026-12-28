import { publishCommand } from "@r_masseater/msch-release/publish-workspace";

import { auditCommand } from "#/audit-repositories/index.ts";
import { ciCommand } from "#/ci-command/index.ts";
import { verifyCommand } from "#/verify-workspace/index.ts";

import { taskCommand } from "./task-command.ts";

/**
 * @hime5 msch.subcommands.all
 * @internal
 */
export const SUBCOMMANDS = [
  verifyCommand,
  ciCommand,
  auditCommand,
  publishCommand,
  taskCommand,
] as const;
