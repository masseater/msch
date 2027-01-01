import { Config, Console, Effect, FileSystem, Option, Path, Predicate, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";

/** @hime5 msch.run-snapshot.variable */
const RUN_SNAPSHOT = "MSCH_RUN_SNAPSHOT";

/** @hime5 msch.run-snapshot.file-name */
const FILE_NAME = "run.json";

/** @hime5 msch.run-snapshot.task-marker */
const TASK_MARKER = "VP_RUN";

export type RunConfig = NonNullable<UserConfig["run"]>;

/** @hime5 msch.run-snapshot.run-value */
const RunValue = Schema.declare((input: unknown): input is RunConfig => Predicate.isObject(input));

/** @hime5 msch.run-snapshot.snapshot */
const Snapshot = Schema.fromJsonString(Schema.Struct({ root: Schema.String, run: RunValue }));

/** @internal */
export const snapshotEnv = (directory: string): Readonly<Record<string, string>> => ({
  [RUN_SNAPSHOT]: directory,
});

/** @internal */
export const snapshotDirectory = Effect.fn(
  function* snapshotDirectory() {
    const directory = yield* Config.option(Config.String(RUN_SNAPSHOT));
    const task = yield* Config.option(Config.String(TASK_MARKER));
    return pipe(
      directory,
      Option.filter(() => Option.isNone(task)),
    );
  },
  Effect.orElseSucceed(() => Option.none<string>()),
);

const snapshotFile = Effect.fn(function* snapshotFile(directory: string) {
  const path = yield* Path.Path;
  return path.join(directory, FILE_NAME);
});

/** @internal */
export const savedRun = Effect.fn(
  function* savedRun(directory: string, root: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const file = yield* snapshotFile(directory);
    const text = yield* fileSystem.readFileString(file);
    const snapshot = yield* Schema.decodeEffect(Snapshot)(text);
    return pipe(
      Option.some(snapshot),
      Option.filter((saved) => saved.root === root),
      Option.map((saved) => saved.run),
    );
  },
  Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(Option.none<RunConfig>())),
  Effect.catchTag("SchemaError", () => Effect.succeed(Option.none<RunConfig>())),
  Effect.tapError(({ message }) =>
    Console.error(
      `msch: the run tasks saved for this command could not be read, so they are built again: ${message}`,
    ),
  ),
  Effect.orElseSucceed(() => Option.none<RunConfig>()),
);

/** @internal */
export const savingRun = Effect.fn(
  function* savingRun(directory: string, root: string, run: RunConfig) {
    const fileSystem = yield* FileSystem.FileSystem;
    const file = yield* snapshotFile(directory);
    const text = yield* Schema.encodeEffect(Snapshot)({ root, run });
    yield* fileSystem.writeFileString(file, text, { flag: "wx" });
  },
  Effect.catchReason("PlatformError", "AlreadyExists", () => Effect.void),
  Effect.tapError(({ message }) =>
    Console.error(
      `msch: the run tasks could not be saved, so every process of this command builds them again: ${message}`,
    ),
  ),
  Effect.ignore(),
);
