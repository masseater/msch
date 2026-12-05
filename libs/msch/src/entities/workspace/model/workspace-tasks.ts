import type { PackageJson } from "@r_masseater/masseater-utils/kestrion";
import { resolvedViteConfig as sharedConfig } from "@r_masseater/masseater-utils/vite-config";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";

import { nestedValues, propertyValue, stringsIn } from "./config-literal.ts";
import type { FoundString } from "./config-literal.ts";
import { settingsInvalid } from "./workspace-config-source.ts";

export const TASK_NAMES = { verify: "verify", test: "test", cargoTest: "cargo-test" } as const;

export const TEST_TASK_NAMES: readonly string[] = [TASK_NAMES.test, TASK_NAMES.cargoTest];

export const VERIFY_TASK = ["tasks", TASK_NAMES.verify] as const;

export const TEST_TASK = ["tasks", TASK_NAMES.test] as const;

const CARGO_TEST_TASK = ["tasks", TASK_NAMES.cargoTest] as const;

const NATIVE_TASK = ["tasks", "native"] as const;

export const RUN_TASKS = ["run", "tasks"] as const;

export interface WorkspaceTasks {
  readonly verify: readonly string[];
  readonly test: readonly string[];
  readonly native: readonly string[];
}

export const NO_TASKS: WorkspaceTasks = { verify: [], test: [], native: [] };

const Tasks = Schema.Struct({ verify: Schema.Unknown });
const isVerified = Schema.is(Schema.Struct({ run: Schema.Struct({ tasks: Tasks }) }));

export const definesTask =
  (path: readonly [string, string]) =>
  (program: unknown): boolean =>
    Arr.isReadonlyArrayNonEmpty(nestedValues(path)(program));

const DEPENDS_ON = "dependsOn";

const testsInVerify = (program: unknown): readonly FoundString[] =>
  pipe(
    nestedValues(VERIFY_TASK)(program),
    Arr.flatMap((verify) => Option.toArray(propertyValue(DEPENDS_ON)(verify))),
    Arr.flatMap(stringsIn),
    Arr.filter(({ text }) => text === TASK_NAMES.test),
  );

export const testsItself = (program: unknown): boolean =>
  definesTask(TEST_TASK)(program) || Arr.isReadonlyArrayNonEmpty(testsInVerify(program));

const CargoTasks = Schema.Struct({ cargo: Schema.Unknown });
const checksCargo = Schema.is(Schema.Struct({ run: Schema.Struct({ tasks: CargoTasks }) }));

const resolvedConfig = (file: string): Effect.Effect<Option.Option<unknown>> =>
  Effect.tryPromise({
    try: () => sharedConfig(file),
    catch: () => settingsInvalid(file)("vite.config.ts does not load."),
  }).pipe(Effect.option);

export const hasVerifyTask = Effect.fn("hasVerifyTask")(function* hasVerifyTask(file: string) {
  const config = yield* resolvedConfig(file);
  return Option.exists(config, isVerified);
});

export const hasCargoTask = Effect.fn("hasCargoTask")(function* hasCargoTask(file: string) {
  const config = yield* resolvedConfig(file);
  return Option.exists(config, checksCargo);
});

const shipsAddon = (manifest: Option.Option<PackageJson>): boolean =>
  Option.exists(manifest, (found) => Predicate.isNotUndefined(found.native));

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
