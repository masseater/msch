import { failWhenAny, writeProblems } from "@r_masseater/msch-workspace/output";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

const treeShaking = Effect.fn(function* treeShaking(input: {
  readonly directories: readonly string[];
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const { checkTreeShaking } = yield* Effect.promise(() => import("./tree-shaking.ts"));
  const found = yield* checkTreeShaking(root, input.directories);
  const problems = sortProblems(found);
  yield* writeProblems(root)(problems);
  return yield* failWhenAny(problems.length);
});

/**
 * @hime5 msch.tree-shaking-command.command
 * @internal
 */
export const treeShakingCommand = Command.make(
  "tree-shaking",
  {
    directories: Argument.String("directory").pipe(
      Argument.withDescription("The workspace directories to check, every packed one when none"),
      Argument.variadic(),
    ),
  },
  treeShaking,
).pipe(Command.withDescription("Checks that the packed workspaces tree-shake for a consumer"));
