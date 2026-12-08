import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { resolvedViteConfig as sharedConfig } from "@r_masseater/node-repo/vite-config";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";

import { nestedValues, propertyValue, stringsIn } from "./config-literal.ts";
import type { FoundString } from "./config-literal.ts";
import { settingsInvalid } from "./workspace-config-source.ts";

/**
 * Names of the tasks msch expects a workspace to run.
 * @hime5 msch.workspace-tasks.task-names
 */
export const TASK_NAMES = { verify: "verify", test: "test", cargoTest: "cargo-test" } as const;

/**
 * Tasks that run tests, which stay out of verify.
 * @hime5 msch.workspace-tasks.test-task-names
 */
export const TEST_TASK_NAMES: readonly string[] = [TASK_NAMES.test, TASK_NAMES.cargoTest];

/**
 * Path of a workspace's verify task in its run settings.
 * @hime5 msch.workspace-tasks.verify-task
 */
export const VERIFY_TASK = ["tasks", TASK_NAMES.verify] as const;

/**
 * Path of a workspace's test task in its run settings.
 * @hime5 msch.workspace-tasks.test-task
 */
export const TEST_TASK = ["tasks", TASK_NAMES.test] as const;

/**
 * Path of a workspace's Rust test task in its run settings.
 * @hime5 msch.workspace-tasks.cargo-test-task
 */
const CARGO_TEST_TASK = ["tasks", TASK_NAMES.cargoTest] as const;

/**
 * Path of a workspace's native addon build task in its run settings.
 * @hime5 msch.workspace-tasks.native-task
 */
const NATIVE_TASK = ["tasks", "native"] as const;

/**
 * Path of the tasks in a Vite+ config.
 * @hime5 msch.workspace-tasks.run-tasks
 */
export const RUN_TASKS = ["run", "tasks"] as const;

/** The verify, test and native tasks a workspace runs, by full task name. */
export interface WorkspaceTasks {
  readonly verify: readonly string[];
  readonly test: readonly string[];
  readonly native: readonly string[];
}

/**
 * Tasks of a workspace that runs none.
 * @hime5 msch.workspace-tasks.no-tasks
 */
export const NO_TASKS: WorkspaceTasks = { verify: [], test: [], native: [] };

/** Shape of run tasks that include verify. */
const Tasks = Schema.Struct({ verify: Schema.Unknown });

/** Tells whether a resolved config defines a verify task. */
const isVerified = Schema.is(Schema.Struct({ run: Schema.Struct({ tasks: Tasks }) }));

/** Tells whether a config program defines the task at a path. */
export const definesTask =
  (path: readonly [string, string]) =>
  (program: unknown): boolean =>
    Arr.isReadonlyArrayNonEmpty(nestedValues(path)(program));

/**
 * Task setting that lists the tasks run before it.
 * @hime5 msch.workspace-tasks.depends-on
 */
const DEPENDS_ON = "dependsOn";

/** Finds the test task among the tasks verify depends on. */
const testsInVerify = (program: unknown): readonly FoundString[] =>
  pipe(
    nestedValues(VERIFY_TASK)(program),
    Arr.flatMap((verify) => Option.toArray(propertyValue(DEPENDS_ON)(verify))),
    Arr.flatMap(stringsIn),
    Arr.filter(({ text }) => text === TASK_NAMES.test),
  );

/** Tells whether a workspace runs its own tests, through a test task or verify. */
export const testsItself = (program: unknown): boolean =>
  definesTask(TEST_TASK)(program) || Arr.isReadonlyArrayNonEmpty(testsInVerify(program));

/** Shape of run tasks that include a cargo task. */
const CargoTasks = Schema.Struct({ cargo: Schema.Unknown });

/** Tells whether a resolved config defines a cargo task. */
const checksCargo = Schema.is(Schema.Struct({ run: Schema.Struct({ tasks: CargoTasks }) }));

/** Loads a Vite config with the shared settings applied, if it loads. */
const resolvedConfig = (file: string): Effect.Effect<Option.Option<unknown>> =>
  Effect.tryPromise({
    try: () => sharedConfig(file),
    catch: () => settingsInvalid(file)("vite.config.ts does not load."),
  }).pipe(Effect.option);

/** Tells whether a workspace's Vite config defines verify. */
export const hasVerifyTask = Effect.fn("hasVerifyTask")(function* hasVerifyTask(file: string) {
  const config = yield* resolvedConfig(file);
  return Option.exists(config, isVerified);
});

/** Tells whether a workspace's Vite config defines a cargo task. */
export const hasCargoTask = Effect.fn("hasCargoTask")(function* hasCargoTask(file: string) {
  const config = yield* resolvedConfig(file);
  return Option.exists(config, checksCargo);
});

/** Tells whether a package ships a native addon. */
const shipsAddon = (manifest: Option.Option<PackageJson>): boolean =>
  Option.exists(manifest, (found) => Predicate.isNotUndefined(found.native));

/** Lists the tasks a workspace runs, by full task name. */
export const tasksOf =
  (manifest: Option.Option<PackageJson>) =>
  (program: unknown): WorkspaceTasks =>
    pipe(
      manifest,
      Option.flatMap((found) => Option.fromUndefinedOr(found.name)),
      Option.match({
        onNone: () => NO_TASKS,
        onSome: (name) => ({
          verify: Arr.filter([`${name}#verify`], () => definesTask(VERIFY_TASK)(program)),
          test: Arr.getSomes([
            Option.liftPredicate(`${name}#test`, () => definesTask(TEST_TASK)(program)),
            Option.liftPredicate(`${name}#cargo-test`, () => definesTask(CARGO_TEST_TASK)(program)),
          ]),
          native: Arr.filter(
            [`${name}#native`],
            () => definesTask(NATIVE_TASK)(program) || shipsAddon(manifest),
          ),
        }),
      }),
    );
