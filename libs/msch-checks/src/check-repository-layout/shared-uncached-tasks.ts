import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { runTasksIn } from "@r_masseater/msch-workspace/workspace";
import {
  keyName,
  literalOf,
  runTasksOf,
  workspaceDirectories,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

type RunTask = ReturnType<typeof runTasksIn>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.shared-uncached-tasks.rule */
const RULE: RuleName = "shared-uncached-task";

/** @hime5 msch.shared-uncached-tasks.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.shared-uncached-tasks.shared */
const SHARED = 2;

/** @hime5 msch.shared-uncached-tasks.own-programs */
const OWN_PROGRAMS = new Set(["node", "vpx", "bun", "deno", "tsx"]);

/** @hime5 msch.shared-uncached-tasks.uncached-task */
const UncachedTask = Schema.Struct({
  cache: Schema.Literal(false),
  command: Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]),
});

const decodeUncachedTask = Schema.decodeUnknownOption(UncachedTask);

const encodeDefinition = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.shared-uncached-tasks.uncached-definition */
interface UncachedDefinition {
  readonly directory: string;
  readonly file: string;
  readonly position: Pick<Problem, "line" | "column">;
  readonly name: string;
  readonly command: string;
  readonly definition: string;
}

const commandText = (command: typeof UncachedTask.Type.command): string =>
  Arr.join(Arr.ensure(command), " && ");

const runsOwnProgram = (command: string): boolean =>
  pipe(
    launchesIn(command),
    Arr.some(
      (launch) =>
        OWN_PROGRAMS.has(launch.program) ||
        Option.exists(Arr.head(launch.words), Str.includes("/")),
    ),
  );

/** @hime5 msch.shared-uncached-tasks.config-file */
type ConfigFile = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file" | "source"> & {
  readonly directory: string;
};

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

const definitionsIn = Effect.fn(function* definitionsIn(root: string, directory: string) {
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

/** @internal */
export const checkSharedUncachedTasks = Effect.fn(function* checkSharedUncachedTasks(root: string) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => definitionsIn(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.flatten(found),
    Arr.groupBy(({ name, definition }) => `${name}\u0000${definition}`),
    Rec.values,
    Arr.flatMap(problemsOf),
  );
});
