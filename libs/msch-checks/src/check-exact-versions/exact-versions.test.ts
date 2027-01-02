import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { constantFrom, integer, record } from "fast-check";

import { isRange } from "./exact-versions.ts";

/** @hime5 msch.test.exact-versions.runs */
const RUNS = 100;

/** @hime5 msch.test.exact-versions.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.exact-versions.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.exact-versions.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.exact-versions.range-prefixes */
const RANGE_PREFIXES: readonly string[] = ["^", "~", ">=", "<=", ">", "<"];

/** @hime5 msch.test.exact-versions.exact-protocols */
const EXACT_PROTOCOLS: readonly string[] = [
  "catalog:",
  "workspace:*",
  "link:../x",
  "github:owner/repo",
  "owner/repo#abc",
];

/** @hime5 msch.test.exact-versions.field-check */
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

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

/** @hime5 msch.test.exact-versions.semver-arb */
const semverArb = record({
  major: integer({ min: 0, max: 20 }),
  minor: integer({ min: 0, max: 30 }),
  patch: integer({ min: 0, max: 50 }),
}).map(({ major, minor, patch }) => `${String(major)}.${String(minor)}.${String(patch)}`);

oracleProperty({
  id: "msch.check-exact-versions.is-range",
  owns: ["src/check-exact-versions/exact-versions.ts#isRange"],
  law: {
    statement:
      "isRange returns true for semver ranges, wildcards, dist-tags, and npm aliases targeting ranges, and false for pinned semver versions, pinned npm aliases, and non-registry protocols.",
    authority: AUTHORITY,
    limits: "Evaluated on generated semver tuples with range prefixes and fixed protocol forms.",
  },
  histories: {
    arbitrary: record({
      version: semverArb,
      prefix: constantFrom(...RANGE_PREFIXES),
      protocol: constantFrom(...EXACT_PROTOCOLS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({
    prefixed: true,
    wildcard: true,
    aliasedRange: true,
    exact: false,
    prerelease: false,
    aliasedExact: false,
    protocol: false,
  }),
  driver: (plan, observe) => {
    observe("prefixed", isRange(`${plan.prefix}${plan.version}`));
    observe("wildcard", isRange("*"));
    observe("aliasedRange", isRange(`npm:other@^${plan.version}`));
    observe("exact", isRange(plan.version));
    observe("prerelease", isRange(`${plan.version}-rc.5-ab785fc`));
    observe("aliasedExact", isRange(`npm:@scope/other@${plan.version}`));
    observe("protocol", isRange(plan.protocol));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "prefixed",
        law: "prefixed semver is a range",
        expected: expected.prefixed,
      }),
      checkField({
        observations,
        checkpoint: "wildcard",
        law: "wildcard is a range",
        expected: expected.wildcard,
      }),
      checkField({
        observations,
        checkpoint: "aliasedRange",
        law: "npm alias with range is a range",
        expected: expected.aliasedRange,
      }),
      checkField({
        observations,
        checkpoint: "exact",
        law: "pinned semver is exact",
        expected: expected.exact,
      }),
      checkField({
        observations,
        checkpoint: "prerelease",
        law: "pinned prerelease is exact",
        expected: expected.prerelease,
      }),
      checkField({
        observations,
        checkpoint: "aliasedExact",
        law: "pinned npm alias is exact",
        expected: expected.aliasedExact,
      }),
      checkField({
        observations,
        checkpoint: "protocol",
        law: "non-registry protocol is exact",
        expected: expected.protocol,
      }),
    ]),
});
