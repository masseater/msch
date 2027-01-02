import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { addonTasksOf } from "./addon-tasks-of.ts";
import { addonTest } from "./addon-tasks.ts";

/** @hime5 msch.test.addon-tasks.runs */
const RUNS = 100;

/** @hime5 msch.test.addon-tasks.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.addon-tasks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.addon-tasks.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.addon-tasks.crate-inputs */
const CRATE_INPUTS = [{ pattern: "native/core/src/**", base: "workspace" }] as const;

/** @hime5 msch.test.addon-tasks.crates */
const CRATES = [
  { names: [], flags: "--workspace" },
  { names: ["lint"], flags: "-p lint" },
  { names: ["lint", "lint-core", "lint-node"], flags: "-p lint -p lint-core -p lint-node" },
] as const;

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

const cargoTestCommandFor = (flags: string, release: boolean): string => {
  if (release) {
    return `cargo nextest run ${flags} --release --locked --no-tests=pass`;
  }
  return `cargo nextest run ${flags} --locked --no-tests=pass`;
};

/** @hime5 msch.test.addon-tasks.fields */
const Fields = Schema.Record(Schema.String, Schema.Unknown);

const isFields = Schema.is(Fields);

const taskField = (
  task: unknown,
  field: "command" | "input" | "output" | "untrackedEnv",
): unknown => {
  if (!isFields(task)) {
    return "";
  }
  if (field === "command") {
    return Rec.get(task, field).pipe(Option.getOrElse((): unknown => []));
  }
  return Option.fromNullishOr(task["cache"]).pipe(
    Option.filter(isFields),
    Option.flatMap(Rec.get(field)),
    Option.getOrElse((): unknown => []),
  );
};

/** @hime5 msch.test.addon-tasks.downloading-tasks */
const DOWNLOADING_TASKS = ["cargo-test", "native", "native:release"] as const;

const passesProxyTo = (tasks: ReturnType<typeof addonTasksOf>): boolean =>
  pipe(
    DOWNLOADING_TASKS,
    Arr.every((name) => {
      const passed = taskField(tasks[name], "untrackedEnv");
      return Arr.isArray(passed) && Arr.contains(passed, "HTTPS_PROXY");
    }),
  );

oracleProperty({
  id: "msch.addon-tasks.dev-release-and-dag",
  owns: [
    "src/addon-tasks/addon-tasks-of.ts#addonTasksOf",
    "src/addon-tasks/addon-tasks-of.ts#ADDON_TEST",
  ],
  law: {
    statement:
      "addonTasksOf defines cargo-test, native (dev), native:release, and build depending on native without defining a cargo lint task, respects the release option, passes the proxy and certificate variables to every task that may download without keying its cache by them, gives native and native:release exactly the inputs of cargo-test so that a change outside the crates, such as the package.json, keeps them cached, and ADDON_TEST depends on native and cargo-test. cargo-test runs the tests of every crate it is given, and of the whole cargo workspace when it is given none because cargo could not be asked.",
    authority: AUTHORITY,
    limits: "Evaluated over enumerated crate lists and release flags.",
  },
  histories: {
    arbitrary: record({
      crates: constantFrom(...CRATES),
      release: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    hasCargo: false,
    cargoTestCommand: cargoTestCommandFor(plan.crates.flags, plan.release),
    nativeCommand: "node bin/build-native.ts --profile dev",
    nativeReleaseCommand: "node bin/build-native.ts --profile release",
    cargoTestInputs: CRATE_INPUTS,
    nativeInputs: CRATE_INPUTS,
    nativeReleaseInputs: CRATE_INPUTS,
    nativeOutputs: ["native/*.node"],
    nativeReleaseOutputs: ["native/release/*.node"],
    passesProxy: true,
    addonTestDependsOn: ["native", "cargo-test"],
  }),
  driver: (plan, observe) => {
    const tasks = addonTasksOf({
      crates: plan.crates.names,
      command: "node bin/build-native.ts",
      inputs: CRATE_INPUTS,
      release: plan.release,
    });
    observe("result", {
      hasCargo: Rec.has(tasks, "cargo"),
      cargoTestCommand: taskField(tasks["cargo-test"], "command"),
      nativeCommand: taskField(tasks["native"], "command"),
      nativeReleaseCommand: taskField(tasks["native:release"], "command"),
      cargoTestInputs: taskField(tasks["cargo-test"], "input"),
      nativeInputs: taskField(tasks["native"], "input"),
      nativeReleaseInputs: taskField(tasks["native:release"], "input"),
      nativeOutputs: taskField(tasks["native"], "output"),
      nativeReleaseOutputs: taskField(tasks["native:release"], "output"),
      passesProxy: passesProxyTo(tasks),
      addonTestDependsOn: addonTest().dependsOn,
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "addon task definitions and dependencies", expected),
});
