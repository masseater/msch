import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Boolean as Bool } from "effect";
import { boolean, record } from "fast-check";

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";

import { workspaceDependencies } from "./workspace-dependencies.ts";

/** @hime5 msch.test.workspace-dependencies.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.workspace-dependencies.runs */
const RUNS = 100;

/** @hime5 msch.test.workspace-dependencies.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.workspace-dependencies.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.workspace-dependencies.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.workspace-dependencies.workspace-plan */
interface WorkspacePlan {
  readonly depWorkspace: boolean;
  readonly peerWorkspace: boolean;
  readonly duplicateInBoth: boolean;
  readonly externalDep: boolean;
}

/** @hime5 msch.test.workspace-dependencies.workspace-plan-arb */
const workspacePlanArb = record({
  depWorkspace: boolean(),
  peerWorkspace: boolean(),
  duplicateInBoth: boolean(),
  externalDep: boolean(),
});

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const maybeEntry = (
  enabled: boolean,
  name: string,
  specifier: string,
): Readonly<Record<string, string>> =>
  Bool.match(enabled, {
    onTrue: () => ({ [name]: specifier }),
    onFalse: () => ({}),
  });

const manifestOf = (plan: WorkspacePlan): VersionedPackageJson => ({
  name: "@r_masseater/cli",
  version: "0.1.0",
  dependencies: {
    ...maybeEntry(plan.depWorkspace, "@r_masseater/a", "workspace:^"),
    ...maybeEntry(plan.duplicateInBoth, "@r_masseater/shared", "workspace:*"),
    ...maybeEntry(plan.externalDep, "yaml", "catalog:"),
  },
  peerDependencies: {
    ...maybeEntry(plan.duplicateInBoth, "@r_masseater/shared", "workspace:^"),
    ...maybeEntry(plan.externalDep, "effect", "^4.1.0"),
    ...maybeEntry(plan.peerWorkspace, "@r_masseater/b", "workspace:^"),
  },
});

oracleProperty({
  id: "msch.publish-workspace.workspace-dependencies",
  owns: ["src/publish-workspace/dispatch-publish/workspace-dependencies.ts#workspaceDependencies"],
  law: {
    statement:
      "workspaceDependencies returns deduplicated package names using workspace: specifiers from both dependencies and peerDependencies, ignoring non-workspace specifiers.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated manifests combining workspace:, catalog:, and semver specifiers.",
  },
  histories: {
    arbitrary: workspacePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const expected: string[] = [];
    if (plan.depWorkspace) {
      expected.push("@r_masseater/a");
    }
    if (plan.duplicateInBoth) {
      expected.push("@r_masseater/shared");
    }
    if (plan.peerWorkspace) {
      expected.push("@r_masseater/b");
    }
    return { names: expected };
  },
  driver: (plan, observe) => {
    observe("names", [...workspaceDependencies(manifestOf(plan))]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "names",
      law: "workspaceDependencies collects deduplicated workspace: dependencies and peerDependencies",
      expected: expected.names,
    }),
});
