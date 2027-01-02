import { VP_SUBCOMMAND } from "@r_masseater/msch-vocabulary";
import { firstPositionalArg } from "@r_masseater/msch-workspace/command-operands";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { runTasksIn } from "@r_masseater/msch-workspace/workspace";
import {
  keyName,
  literalOf,
  propertyValue,
  runTasksOf,
  workspaceDirectories,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

type RunTask = ReturnType<typeof runTasksIn>[number];
type RunTasks = Option.Option.Value<Effect.Success<ReturnType<typeof runTasksOf>>>;

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.unlocked-tasks.rule */
const RULE: RuleName = "unlocked-task";

/** @hime5 msch.unlocked-tasks.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.unlocked-tasks.vp-value-flags */
const VP_VALUE_FLAGS = new Set([
  "-C",
  "--dir",
  "--cwd",
  "-c",
  "--config",
  "--filter",
  "-F",
  "--mode",
  "-m",
  "--logLevel",
  "-l",
]);

/** @hime5 msch.unlocked-tasks.dependency-subcommands */
const DEPENDENCY_SUBCOMMANDS: ReadonlySet<string> = new Set(Rec.values(VP_SUBCOMMAND));

const readsDependencies = (line: string): boolean =>
  pipe(
    launchesIn(line),
    Arr.some(
      (launch) =>
        launch.program === "vp" &&
        Option.exists(firstPositionalArg(launch.args, VP_VALUE_FLAGS), (subcommand) =>
          DEPENDENCY_SUBCOMMANDS.has(subcommand),
        ),
    ),
  );

const decodeCommand = Schema.decodeUnknownOption(
  Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]),
);

const commandOf = (task: RunTask): Option.Option<string> =>
  pipe(
    propertyValue("command")(task.value),
    Option.getOrElse(() => task.value),
    literalOf,
    Option.flatMap(decodeCommand),
    Option.flatMap((command) => Arr.findFirst(Arr.ensure(command), readsDependencies)),
  );

const tracksLockfiles = (task: RunTask): boolean =>
  pipe(
    propertyValue("cache")(task.value),
    Option.flatMap(literalOf),
    Option.match({
      onNone: () => Option.isNone(propertyValue("cache")(task.value)),
      onSome: (cache) => cache !== false,
    }),
  );

const problemsOf = ({ file, source, tasks }: RunTasks): readonly Problem[] =>
  pipe(
    tasks,
    Arr.filter(tracksLockfiles),
    Arr.flatMap((task) =>
      pipe(
        commandOf(task),
        Option.map((command): Problem => ({
          file,
          ...positionOf(source)(task.start),
          rule: RULE,
          message: `The task ${keyName(task.key)} runs ${command} with inputs written by hand. It then reruns after every lockfile change, and it does not rerun when a dependency of a dependency moves. Set cache to lockedCache() from @r_masseater/msch/locked-inputs.`,
        })),
        Option.toArray,
      ),
    ),
  );

/** @internal */
export const checkUnlockedTasks = Effect.fn(function* checkUnlockedTasks(root: string) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => runTasksOf(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.getSomes(found), Arr.flatMap(problemsOf));
});
