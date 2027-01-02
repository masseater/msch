import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { agedFlags } from "./plugin-lock.ts";

/** @hime5 msch.test.plugin-lock.runs */
const RUNS = 100;

/** @hime5 msch.test.plugin-lock.lowest */
const LOWEST = 0;

/** @hime5 msch.test.plugin-lock.vacant */
const VACANT = 0;

/** @hime5 msch.test.plugin-lock.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.plugin-lock.max-direct */
const MAX_DIRECT = 5;

/** @hime5 msch.test.plugin-lock.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.plugin-lock.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.plugin-lock.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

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

/** @hime5 msch.test.plugin-lock.plan-arb */
const planArb = record({
  scope: constantFrom("", "@owner", "@acme", "@scope"),
  pkg: constantFrom("plugin", "tool", "addon"),
  direct: array(constantFrom("@owner/lib", "native", "effect", "@scope/core", "semver"), {
    minLength: LOWEST,
    maxLength: MAX_DIRECT,
  }),
});

const packageNameOf = (scope: string, pkg: string): string => {
  if (scope.length === VACANT) {
    return pkg;
  }
  return `${scope}/${pkg}`;
};

const scopeFlagOf = (scope: string): readonly string[] => {
  if (scope.length === VACANT) {
    return [];
  }
  return [`--min-release-age-exclude=${scope}/*`];
};

oracleProperty({
  id: "msch.publish-workspace.aged-flags",
  owns: ["src/publish-workspace/pack-package/plugin-lock.ts#agedFlags"],
  law: {
    statement:
      "agedFlags sets --min-release-age=1, exempts the plugin's own @scope/* when scoped, and exempts every direct dependency in order.",
    authority: AUTHORITY,
    limits: "Evaluated on scoped and unscoped plugin names with up to 5 direct dependencies.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const depFlags = pipe(
      plan.direct,
      Arr.map((dep) => `--min-release-age-exclude=${dep}`),
    );
    return {
      flags: ["--min-release-age=1", ...scopeFlagOf(plan.scope), ...depFlags],
    };
  },
  driver: (plan, observe) => {
    const name = packageNameOf(plan.scope, plan.pkg);
    observe("flags", [...agedFlags({ name, direct: plan.direct })]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "flags",
      law: "agedFlags release-age exclusions",
      expected: expected.flags,
    }),
});
