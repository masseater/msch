import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import {
  keyName,
  literalOf,
  propertyValue,
  runTasksOf,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";
import type { RunTask, RunTasks } from "#/shared/workspace/index.ts";

/**
 * Rule name under which a task that reads dependencies without locked inputs is reported.
 * @hime5 msch.unlocked-tasks.rule
 */
const RULE: RuleName = "unlocked-task";

/**
 * How many workspace configs are read at once.
 * @hime5 msch.unlocked-tasks.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * Matches vp commands that read installed dependencies, so their cache must follow the lockfile.
 * @hime5 msch.unlocked-tasks.reads-dependencies
 */
const READS_DEPENDENCIES = /^vp (?:test|pack|build)\b/u;

/** Reads a task command written as one line or as a list of lines. */
const decodeCommand = Schema.decodeUnknownOption(
  Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]),
);

/** Finds the line of a task that runs a command reading installed dependencies. */
const commandOf = (task: RunTask): Option.Option<string> =>
  pipe(
    propertyValue("command")(task.value),
    Option.getOrElse(() => task.value),
    literalOf,
    Option.flatMap(decodeCommand),
    Option.flatMap((command) =>
      Arr.findFirst(Arr.ensure(command), (line) => READS_DEPENDENCIES.test(line)),
    ),
  );

/** Tells whether a task is cached, so hand-written inputs would make it rerun wrongly. */
const tracksLockfiles = (task: RunTask): boolean =>
  pipe(
    propertyValue("cache")(task.value),
    Option.flatMap(literalOf),
    Option.match({
      onNone: () => Option.isNone(propertyValue("cache")(task.value)),
      onSome: (cache) => cache !== false,
    }),
  );

/** Reports cached tasks of one workspace that read dependencies without the LOCKED inputs. */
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
          message: `The task ${keyName(task.key)} runs ${command} with inputs written by hand. It then reruns after every lockfile change, and it does not rerun when a dependency of a dependency moves. Set cache to LOCKED from @r_masseater/msch/locked-inputs.`,
        })),
        Option.toArray,
      ),
    ),
  );

/**
 * Finds cached vp tasks whose inputs are hand-written rather than derived from the lockfile, so
 * they rerun at the wrong times.
 * @internal
 */
export const checkUnlockedTasks = Effect.fn("checkUnlockedTasks")(function* checkUnlockedTasks(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => runTasksOf(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.getSomes(found), Arr.flatMap(problemsOf));
});
