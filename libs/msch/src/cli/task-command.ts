import { treeShakingCommand } from "@r_masseater/msch-checks/check-tree-shaking";
import { entriesCommand } from "@r_masseater/msch-workspace/record-entries";
import { Command } from "effect/cli";

import { clippyCommand } from "#/check-cargo/index.ts";
import { changedCommand } from "#/run-changed/index.ts";
import { usageCommand } from "#/usage/index.ts";

import { dependencyRulesCommand } from "./dependency-rules-command.ts";
import { historyCommand } from "./history-command.ts";
import { publishedCommand } from "./published-command.ts";

/**
 * @hime5 msch.task-command.command
 * @internal
 */
export const taskCommand = Command.make("task").pipe(
  Command.withDescription("Runs what a task of the config that msch builds takes"),
  Command.withSubcommands([
    changedCommand,
    clippyCommand,
    dependencyRulesCommand,
    entriesCommand,
    historyCommand,
    publishedCommand,
    treeShakingCommand,
    usageCommand,
  ]),
  Command.unlisted,
);
