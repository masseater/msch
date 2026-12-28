import { RUN_TASKS } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { LocatedPropertyNode, ObjectExpressionNode, nestedValues } from "./config-literal.ts";
import { workspaceConfigOf } from "./workspace-config-source.ts";

const decodeTaskProperty = Schema.decodeUnknownOption(LocatedPropertyNode);

const decodeTaskObject = Schema.decodeUnknownOption(ObjectExpressionNode);

export type RunTask = typeof LocatedPropertyNode.Type;

/** @hime5 msch-workspace.workspace.task-definitions */
export interface RunTasks {
  readonly file: string;
  readonly source: string;
  readonly tasks: readonly RunTask[];
}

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

export const runTasksOf = Effect.fn(function* runTasksOf(root: string, directory: string) {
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
