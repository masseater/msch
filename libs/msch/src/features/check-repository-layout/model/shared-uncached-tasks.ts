import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { keyName, literalOf, runTasksOf, workspaceDirectories } from "#/shared/workspace/index.ts";
import type { RunTask } from "#/shared/workspace/index.ts";

/**
 * Rule name under which an uncached task copied between workspaces is reported.
 * @hime5 msch.shared-uncached-tasks.rule
 */
const RULE: RuleName = "shared-uncached-task";

/**
 * How many workspace configs are read at once.
 * @hime5 msch.shared-uncached-tasks.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * Number of workspaces from which a task counts as copied.
 * @hime5 msch.shared-uncached-tasks.shared
 */
const SHARED = 2;

/**
 * Command that runs a program of the workspace itself rather than a shared tool.
 * @hime5 msch.shared-uncached-tasks.own-program
 */
const OWN_PROGRAM = /^(?:node|vpx|bun|deno|tsx)$|\//u;

/** Shape of a task that turns caching off. */
const UncachedTask = Schema.Struct({
  cache: Schema.Literal(false),
  command: Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]),
});

/** Reads a task value when it is an uncached task. */
const decodeUncachedTask = Schema.decodeUnknownOption(UncachedTask);

/** Writes a task value as JSON so that equal definitions compare equal. */
const encodeDefinition = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown));

/** An uncached task of a workspace, with where it is written and what it runs. */
interface UncachedDefinition {
  readonly directory: string;
  readonly file: string;
  readonly position: Pick<Problem, "line" | "column">;
  readonly name: string;
  readonly command: string;
  readonly definition: string;
}

/** Writes a task command as one shell line. */
const commandText = (command: typeof UncachedTask.Type.command): string =>
  Arr.join(Arr.ensure(command), " && ");

/** Tells whether a command runs a program of the workspace rather than a shared tool. */
const runsOwnProgram = (command: string): boolean =>
  pipe(
    Str.trim(command),
    Str.split(/\s+/u),
    Arr.head,
    Option.exists((program) => OWN_PROGRAM.test(program)),
  );

/** A workspace config and its text. */
interface ConfigFile {
  readonly directory: string;
  readonly file: string;
  readonly source: string;
}

/** Reads an uncached task that runs a shared tool out of a config. */
const definitionOf =
  ({ directory, file, source }: ConfigFile) =>
  (task: RunTask): Option.Option<UncachedDefinition> =>
    Option.gen(function* uncachedDefinition() {
      const literal = yield* literalOf(task.value);
      const { command } = yield* decodeUncachedTask(literal);
      const text = commandText(command);
      if (runsOwnProgram(text)) {
        return yield* Option.none();
      }
      const definition = yield* encodeDefinition(literal);
      return {
        directory,
        file,
        position: positionOf(source)(task.start),
        name: keyName(task.key),
        command: text,
        definition,
      };
    });

/** Lists the uncached tasks a workspace defines. */
const definitionsIn = Effect.fn("definitionsIn")(function* definitionsIn(
  root: string,
  directory: string,
) {
  const found = yield* runTasksOf(root, directory);
  if (Option.isNone(found)) {
    return [];
  }
  const { file, source, tasks } = found.value;
  return pipe(
    tasks,
    Arr.flatMap((task) => Option.toArray(definitionOf({ directory, file, source })(task))),
  );
});

/** Reports a task definition that several workspaces copy. */
const problemsOf = (definitions: readonly UncachedDefinition[]): readonly Problem[] => {
  const directories = pipe(
    definitions,
    Arr.map(({ directory }) => directory),
    Arr.dedupe,
  );
  if (directories.length < SHARED) {
    return [];
  }
  return pipe(
    definitions,
    Arr.map(({ file, position, name, command }): Problem => ({
      file,
      ...position,
      rule: RULE,
      message: `The uncached task ${name} (${command}) is written the same way in ${Arr.join(directories, ", ")}. Write it once in a shared helper and spread it into each run.tasks, so that a change to it reaches every workspace.`,
    })),
  );
};

/**
 * Reports uncached tasks that several workspaces copy instead of sharing.
 * @internal
 */
export const checkSharedUncachedTasks = Effect.fn("checkSharedUncachedTasks")(
  function* checkSharedUncachedTasks(root: string) {
    const directories = yield* workspaceDirectories(root);
    const found = yield* Effect.forEach(
      directories,
      (directory) => definitionsIn(root, directory),
      { concurrency: READ_CONCURRENCY },
    );
    return pipe(
      Arr.flatten(found),
      Arr.groupBy(({ name, definition }) => `${name}\u0000${definition}`),
      Rec.values,
      Arr.flatMap(problemsOf),
    );
  },
);
