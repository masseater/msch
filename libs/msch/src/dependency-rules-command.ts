import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Command } from "effect/cli";

/** @hime5 msch.dependency-rules-command.name */
const NAME = "dependency-rules";

const check = Effect.fn(function* check() {
  const files = yield* RepositoryFiles;
  const { dependencyRules } = yield* Effect.promise(() => import("#/check-dependencies/index.ts"));
  const { reportTool } = yield* Effect.promise(() => import("./report-tool.ts"));
  return yield* reportTool(dependencyRules(), files.resolve("."));
});

/**
 * @hime5 msch.dependency-rules-command.command
 * @internal
 */
export const dependencyRulesCommand = Command.make(NAME, {}, check).pipe(
  Command.withDescription(
    "Checks which dependencies the workspaces declare against the dependencyRules key of vite.config.ts",
  ),
);
