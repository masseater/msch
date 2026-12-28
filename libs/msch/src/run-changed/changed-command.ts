import { failWhenAny } from "@r_masseater/msch-workspace/output";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect } from "effect";
import { Argument, Command } from "effect/cli";

/** @hime5 msch.changed-command.success */
const SUCCESS = 0;

/** @hime5 msch.changed-command.one-failure */
const ONE_FAILURE = 1;

/** @hime5 msch.changed-command.runtime-separator */
const RUNTIME_SEPARATOR = " ";

const runtimeOf = (): string =>
  Arr.join([process.platform, process.arch, process.version], RUNTIME_SEPARATOR);

const changed = Effect.fn(function* changed(input: {
  readonly program: string;
  readonly rest: readonly string[];
}) {
  const files = yield* RepositoryFiles;
  const { runChanged } = yield* Effect.promise(() => import("./run.ts"));
  const code = yield* runChanged(files.resolve("."), {
    command: [input.program, ...input.rest],
    runtime: runtimeOf(),
  });
  if (code !== SUCCESS) {
    return yield* failWhenAny(ONE_FAILURE);
  }
  return yield* Effect.void;
});

/**
 * @hime5 msch.changed-command.command
 * @internal
 */
export const changedCommand = Command.make(
  "changed",
  {
    program: Argument.String("command").pipe(
      Argument.withDescription("The command to run, written after --"),
    ),
    rest: Argument.String("argument").pipe(
      Argument.withDescription("The arguments of the command"),
      Argument.variadic(),
    ),
  },
  changed,
).pipe(
  Command.withDescription(
    "Runs a command with the paths of the workspaces whose inputs changed since it last passed",
  ),
);
