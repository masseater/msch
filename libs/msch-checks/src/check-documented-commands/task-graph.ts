import { run } from "@r_masseater/node-repo/process";
import { ancestors } from "@r_masseater/quinvaro";
import { Array as Arr, Context, Effect, Option, Record as Rec, Schema, Struct, pipe } from "effect";

/**
 * @hime5 msch.task-graph.root
 * @internal
 */
export const ROOT = ".";

/** @hime5 msch.task-graph.repository-ancestor */
const REPOSITORY_ANCESTOR = 1;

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

const ancestorsOf = (file: string): readonly string[] => [
  ...Arr.dropRight(ancestors(file), REPOSITORY_ANCESTOR),
  ROOT,
];

/** @internal */
export const packageHolding = ({ packages }: TaskGraph, file: string): Option.Option<string> =>
  pipe(
    ancestorsOf(file),
    Arr.findFirst((directory) => Rec.has(packages, directory)),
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
