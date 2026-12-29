import { run } from "@r_masseater/node-repo/process";
import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Record as Rec, Schema, pipe } from "effect";

import type { VersionedPackageJson } from "./manifest.ts";

/** @hime5 msch.graph.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.graph.task */
const Task = Schema.Struct({ package: Schema.String, name: Schema.String });

/** @hime5 msch.graph.task-graph */
const TaskGraph = Schema.fromJsonString(
  Schema.Struct({ workspaceRoot: Schema.String, tasks: Schema.Record(Schema.String, Task) }),
);

/** @internal */
export type Tasks = readonly (typeof Task.Type)[];

/**
 * @hime5 msch.graph.listed
 * @internal
 */
export interface Listed {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly tasks: readonly string[];
}

/**
 * @hime5 msch.graph.graph-tasks
 * @internal
 */
export const graphTasks = run("vp", ["run", "--json"]).pipe(
  Effect.flatMap(Schema.decodeEffect(TaskGraph)),
  Effect.map(({ tasks }): Tasks => Rec.values(tasks)),
);

/** @internal */
export const workspacesOf = (tasks: Tasks): readonly string[] =>
  pipe(
    tasks,
    Arr.map((task) => task.package),
    Arr.dedupe,
  );

const tasksIn = (tasks: Tasks, directory: string): readonly string[] =>
  pipe(
    tasks,
    Arr.filter((task) => task.package === directory),
    Arr.map(({ name }) => name),
  );

/** @internal */
export const listedAt = Effect.fn(function* listedAt(tasks: Tasks, directory: string) {
  const manifest = yield* readVersionedPackageJson(directory);
  return { directory, manifest, tasks: tasksIn(tasks, directory) } satisfies Listed;
});

/** @internal */
export const listedIn = Effect.fn(function* listedIn(tasks: Tasks) {
  return yield* Effect.forEach(workspacesOf(tasks), (directory) => listedAt(tasks, directory), {
    concurrency: READ_CONCURRENCY,
  });
});
