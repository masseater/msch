import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Record as Rec } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { ADDON_TEST, addonTasksOf } from "./addon-tasks.ts";

/** @hime5 msch.test.addon-tasks.runs */
const RUNS = 100;

/** @hime5 msch.test.addon-tasks.one */
const ONE = 1;

/** @hime5 msch.test.addon-tasks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.addon-tasks.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.addon-tasks.crates */
const CRATES: readonly string[] = ["lint", "parser", "checker"];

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

const cargoTestCommandFor = (crate: string, release: boolean): string => {
  if (release) {
    return `cargo test -p ${crate}-core --release --locked`;
  }
  return `cargo test -p ${crate}-core --locked`;
};

const envListFor = (withEnv: boolean): readonly string[] => {
  if (withEnv) {
    return ["HTTPS_PROXY"];
  }
  return [];
};

const taskField = (task: unknown, field: "command" | "output" | "untrackedEnv"): unknown => {
  if (typeof task !== "object" || task === null) {
    return "";
  }
  if (field === "command" && "command" in task) {
    return task.command;
  }
  if ("cache" in task && typeof task.cache === "object" && task.cache !== null) {
    if (field === "output" && "output" in task.cache) {
      return task.cache.output;
    }
    if (field === "untrackedEnv" && "untrackedEnv" in task.cache) {
      return task.cache.untrackedEnv;
    }
  }
  return [];
};

oracleProperty({
  id: "msch.addon-tasks.dev-release-and-dag",
  owns: ["src/addon-tasks.ts#addonTasksOf", "src/addon-tasks.ts#ADDON_TEST"],
  law: {
    statement:
      "addonTasksOf defines cargo-test, native (dev), native:release, and build depending on native without defining a cargo lint task, respects release and untrackedEnv options, and ADDON_TEST depends on native and cargo-test.",
    authority: AUTHORITY,
    limits: "Evaluated over generated crate names, release flags, and untracked env toggles.",
  },
  histories: {
    arbitrary: record({
      crate: constantFrom(...CRATES),
      release: boolean(),
      withEnv: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    hasCargo: false,
    cargoTestCommand: cargoTestCommandFor(plan.crate, plan.release),
    nativeCommand: "node bin/build-native.ts --profile dev",
    nativeReleaseCommand: "node bin/build-native.ts --profile release",
    nativeOutputs: ["native/*.node"],
    nativeReleaseOutputs: ["native/release/*.node"],
    untrackedEnv: envListFor(plan.withEnv),
    addonTestDependsOn: ["native", "cargo-test"],
  }),
  driver: (plan, observe) => {
    const inputs = [{ pattern: "native/core/src/**", base: "workspace" }] as const;
    const tasks = addonTasksOf({
      crate: plan.crate,
      command: "node bin/build-native.ts",
      inputs,
      release: plan.release,
      untrackedEnv: envListFor(plan.withEnv),
    });
    observe("result", {
      hasCargo: Rec.has(tasks, "cargo"),
      cargoTestCommand: taskField(tasks["cargo-test"], "command"),
      nativeCommand: taskField(tasks["native"], "command"),
      nativeReleaseCommand: taskField(tasks["native:release"], "command"),
      nativeOutputs: taskField(tasks["native"], "output"),
      nativeReleaseOutputs: taskField(tasks["native:release"], "output"),
      untrackedEnv: taskField(tasks["cargo-test"], "untrackedEnv"),
      addonTestDependsOn: ADDON_TEST.dependsOn,
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "addon task definitions and dependencies", expected),
});
