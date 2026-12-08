import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { KeySchema, nestedValues } from "./config-literal.ts";
import { workspaceConfigOf } from "./workspace-config-source.ts";
import { RUN_TASKS } from "./workspace-tasks.ts";

/** Shape of one task written in a Vite+ config, with where it starts. */
const TaskProperty = Schema.Struct({
  type: Schema.Literal("Property"),
  computed: Schema.Literal(false),
  key: KeySchema,
  value: Schema.Unknown,
  start: Schema.Finite,
});

/** Shape of the object that holds a config's tasks. */
const TaskObject = Schema.Struct({
  type: Schema.Literal("ObjectExpression"),
  properties: Schema.Array(Schema.Unknown),
});

/** Reads one task of a config. */
const decodeTaskProperty = Schema.decodeUnknownOption(TaskProperty);

/** Reads the object that holds a config's tasks. */
const decodeTaskObject = Schema.decodeUnknownOption(TaskObject);

/** One task as written in a Vite+ config. */
export type RunTask = typeof TaskProperty.Type;

/** The tasks a workspace config defines, with the file and text they come from. */
export interface RunTasks {
  readonly file: string;
  readonly source: string;
  readonly tasks: readonly RunTask[];
}

/** Lists the tasks a parsed config defines. */
export const runTasksIn = (program: unknown): readonly RunTask[] =>
  pipe(
    nestedValues(RUN_TASKS)(program),
    Arr.flatMap((tasks) =>
      pipe(
        decodeTaskObject(tasks),
        Option.map(({ properties }) => properties),
        Option.getOrElse((): readonly unknown[] => []),
      ),
    ),
    Arr.flatMap((property) => Option.toArray(decodeTaskProperty(property))),
  );

/** Reads the tasks a workspace's Vite+ config defines. */
export const runTasksOf = Effect.fn("runTasksOf")(function* runTasksOf(
  root: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  return pipe(
    config,
    Option.map(({ file, source, program }): RunTasks => ({
      file,
      source,
      tasks: runTasksIn(program),
    })),
  );
});
