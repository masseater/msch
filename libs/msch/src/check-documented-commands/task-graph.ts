import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Context, Effect, Option, Record as Rec, Schema, Struct, pipe } from "effect";

/** @hime5 msch.task-graph.package-schema */
const PackageSchema = Schema.Struct({ name: Schema.optional(Schema.String) });

/** @hime5 msch.task-graph.task-schema */
const TaskSchema = Schema.Struct({ package: Schema.String, name: Schema.String });

/** @hime5 msch.task-graph.task-graph-schema */
const TaskGraphSchema = Schema.Struct({
  packages: Schema.Record(Schema.String, PackageSchema),
  tasks: Schema.Record(Schema.String, TaskSchema),
});

export type TaskGraph = typeof TaskGraphSchema.Type;

/** @internal */
export const hasTask =
  ({ tasks }: Pick<TaskGraph, "tasks">) =>
  (directory: string, name: string): boolean =>
    pipe(
      Rec.values(tasks),
      Arr.some((task) => task.package === directory && task.name === name),
    );

const decodeGraph = Schema.decodeEffect(Schema.fromJsonString(TaskGraphSchema));

/** @internal */
export const listedTasks = Effect.fn(
  function* listedTasks(root: string) {
    const text = yield* run("vp", ["run", "--json"], { cwd: root });
    return yield* decodeGraph(text);
  },
  Effect.mapError(Struct.get("message")),
  Effect.result,
);

/** @hime5 msch.task-graph.given-task-graph */
export const GivenTaskGraph = Context.Reference<Option.Option<TaskGraph>>("msch/GivenTaskGraph", {
  defaultValue: () => Option.none(),
});
