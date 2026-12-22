import { Array as Arr, Context, Effect, Option, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

/** @hime5 msch.task-graph.success */
const SUCCESS = 0;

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

const decodeGraph = Schema.decodeUnknownOption(Schema.fromJsonString(TaskGraphSchema));

/** @internal */
export const listedTasks = Effect.fn(
  function* listedTasks(root: string) {
    const handle = yield* ChildProcess.make("vp", ["run", "--json"], {
      cwd: root,
      extendEnv: true,
      stdin: "ignore",
      stderr: "ignore",
    });
    const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
    const code = yield* handle.exitCode;
    return pipe(
      Option.liftPredicate(text, () => Number(code) === SUCCESS),
      Option.flatMap(decodeGraph),
    );
  },
  Effect.scoped,
  Effect.orElseSucceed(() => Option.none<TaskGraph>()),
);

/** @hime5 msch.task-graph.given-task-graph */
export const GivenTaskGraph = Context.Reference<Option.Option<TaskGraph>>("msch/GivenTaskGraph", {
  defaultValue: () => Option.none(),
});
