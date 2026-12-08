import { Context, Effect, Option, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

/**
 * Exit code of a `vp run --json` that listed its tasks, so its output can be trusted.
 * @hime5 msch.task-graph.success
 */
const SUCCESS = 0;

/** Shape of one workspace in the Vite+ task listing, which may carry a package name. */
const PackageSchema = Schema.Struct({ name: Schema.optional(Schema.String) });

/** Shape of one runnable task in the Vite+ task listing: its workspace and its task name. */
const TaskSchema = Schema.Struct({ package: Schema.String, name: Schema.String });

/** Shape of the JSON that `vp run --json` prints, holding every workspace and every task. */
const TaskGraphSchema = Schema.Struct({
  packages: Schema.Record(Schema.String, PackageSchema),
  tasks: Schema.Record(Schema.String, TaskSchema),
});

/**
 * Workspaces and tasks that Vite+ reports for a repository, used to check that documented commands
 * exist.
 */
export type TaskGraph = typeof TaskGraphSchema.Type;

/** Reads the JSON text Vite+ prints into workspaces and tasks, or nothing when it does not fit. */
const decodeGraph = Schema.decodeUnknownOption(Schema.fromJsonString(TaskGraphSchema));

/**
 * Asks Vite+ for the tasks a repository can run, and gives nothing when the command fails or prints
 * something unreadable.
 * @internal
 */
export const listedTasks = Effect.fn("listedTasks")(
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

/**
 * Lets tests supply the tasks of a repository instead of running Vite+, and is empty by default.
 */
export const GivenTaskGraph = Context.Reference<Option.Option<TaskGraph>>("msch/GivenTaskGraph", {
  defaultValue: () => Option.none(),
});
