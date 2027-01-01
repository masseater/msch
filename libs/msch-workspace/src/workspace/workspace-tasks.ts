import { NO_TASKS, TASK_NAMES, VERIFY_TASK } from "@r_masseater/msch-vocabulary";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";

import { viteConfigOf } from "#/vite-config/index.ts";

import { nestedValues, propertyValue, stringsIn } from "./config-literal.ts";
import type { FoundString } from "./config-literal.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.workspace-tasks.test-task */
export const TEST_TASK: readonly [string, string] = ["tasks", TASK_NAMES.test];

/** @hime5 msch.workspace-tasks.cargo-test-task */
const CARGO_TEST_TASK: readonly [string, string] = ["tasks", TASK_NAMES.cargoTest];

/** @hime5 msch.workspace-tasks.native-task */
const NATIVE_TASK: readonly [string, string] = ["tasks", "native"];

/** @hime5 msch.workspace.task-summary */
export interface WorkspaceTasks {
  readonly verify: readonly string[];
  readonly test: readonly string[];
  readonly native: readonly string[];
}

/** @hime5 msch.workspace-tasks.tasks */
const Tasks = Schema.Struct({ verify: Schema.Unknown });

const isVerified = Schema.is(Schema.Struct({ run: Schema.Struct({ tasks: Tasks }) }));

/** @hime5 msch.workspace-tasks.tested */
const Tested = Schema.Struct({ test: Schema.Unknown });

const isTested = Schema.is(Schema.Struct({ run: Schema.Struct({ tasks: Tested }) }));

export const definesTask =
  (path: readonly [string, string]) =>
  (program: unknown): boolean =>
    Arr.isReadonlyArrayNonEmpty(nestedValues(path)(program));

export const definesTestTask = definesTask(TEST_TASK);

/** @internal */
export const definesCargoTest = definesTask(CARGO_TEST_TASK);

/** @hime5 msch.workspace-tasks.depends-on */
const DEPENDS_ON = "dependsOn";

const testsInVerify = (program: unknown): readonly FoundString[] =>
  pipe(
    nestedValues(VERIFY_TASK)(program),
    Arr.flatMap((verify) => Option.toArray(propertyValue(DEPENDS_ON)(verify))),
    Arr.flatMap(stringsIn),
    Arr.filter(({ text }) => text === TASK_NAMES.test),
  );

export const testsItself = (program: unknown): boolean =>
  definesTestTask(program) || Arr.isReadonlyArrayNonEmpty(testsInVerify(program));

export const hasVerifyTask = Effect.fn(function* hasVerifyTask(file: string) {
  const config = yield* viteConfigOf(file).pipe(Effect.option);
  return Option.exists(config, isVerified);
});

export const lacksTestTask = Effect.fn(function* lacksTestTask(file: string) {
  const config = yield* viteConfigOf(file).pipe(Effect.option);
  return Option.exists(config, Predicate.not(isTested));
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
            Option.liftPredicate(`${name}#test`, () => definesTestTask(program)),
            Option.liftPredicate(`${name}#cargo-test`, () => definesCargoTest(program)),
          ]),
          native: Arr.filter(
            [`${name}#native`],
            () => definesTask(NATIVE_TASK)(program) || shipsAddon(manifest),
          ),
        }),
      }),
    );
