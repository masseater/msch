import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option } from "effect";
import { constant, constantFrom, integer, oneof, record } from "fast-check";

import { versionOfTag } from "./released-versions.ts";

/** @hime5 msch.test.released-versions.runs */
const RUNS = 100;

/** @hime5 msch.test.released-versions.lowest */
const LOWEST = 0;

/** @hime5 msch.test.released-versions.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.released-versions.max-part */
const MAX_PART = 99;

/** @hime5 msch.test.released-versions.max-pre */
const MAX_PRE = 20;

/** @hime5 msch.test.released-versions.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.released-versions.authority */
const AUTHORITY = "libs/msch/src/check-upstream-updates/released-versions.ts and repository#2281";

/** @hime5 msch.test.released-versions.prefixes */
const PREFIXES: readonly string[] = ["", "v", "steiger@", "pkg/v", "release-"];

/** @hime5 msch.test.released-versions.pre-labels */
const PRE_LABELS: readonly string[] = ["rc", "beta", "alpha", "next"];

/** @hime5 msch.test.released-versions.non-version-tags */
const NON_VERSION_TAGS: readonly string[] = [
  "",
  "nightly",
  "latest",
  "v1.2",
  "release-1.2",
  "1.2.3/extra",
  "v1.2.3+build",
];

/** @hime5 msch.test.released-versions.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.released-versions.pre-arb */
const preSuffixArb = oneof(
  constant(""),
  record({
    label: constantFrom(...PRE_LABELS),
    num: integer({ min: LOWEST, max: MAX_PRE }),
  }).map(({ label, num }) => `-${label}.${String(num)}`),
);

/** @hime5 msch.test.released-versions.tagged-version-arb */
const taggedVersionArb = record({
  kind: constant("version"),
  prefix: constantFrom(...PREFIXES),
  major: integer({ min: LOWEST, max: MAX_PART }),
  minor: integer({ min: LOWEST, max: MAX_PART }),
  patch: integer({ min: LOWEST, max: MAX_PART }),
  preSuffix: preSuffixArb,
});

/** @hime5 msch.test.released-versions.non-version-arb */
const nonVersionArb = record({
  kind: constant("none"),
  raw: constantFrom(...NON_VERSION_TAGS),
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

const tagOf = (
  plan:
    | { readonly kind: "none"; readonly raw: string }
    | {
        readonly kind: "version";
        readonly prefix: string;
        readonly major: number;
        readonly minor: number;
        readonly patch: number;
        readonly preSuffix: string;
      },
): string => {
  if (plan.kind === "none") {
    return plan.raw;
  }
  return `${plan.prefix}${String(plan.major)}.${String(plan.minor)}.${String(plan.patch)}${plan.preSuffix}`;
};

oracleProperty({
  id: "msch.check-upstream-updates.version-of-tag",
  owns: ["src/check-upstream-updates/released-versions.ts#versionOfTag"],
  law: {
    statement:
      "versionOfTag returns Option.some of the trailing major.minor.patch (with optional -prerelease) for versioned release tags, and Option.none for tags without a trailing semver.",
    authority: AUTHORITY,
    limits:
      "Evaluated on tags built from non-digit-ending prefixes plus valid semver cores/prereleases, and non-version tag strings.",
  },
  histories: {
    arbitrary: oneof(taggedVersionArb, nonVersionArb),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (plan.kind === "none") {
      return { found: false, version: "" };
    }
    const version = `${String(plan.major)}.${String(plan.minor)}.${String(plan.patch)}${plan.preSuffix}`;
    return { found: true, version };
  },
  driver: (plan, observe) => {
    const result = versionOfTag(tagOf(plan));
    observe("found", Option.isSome(result));
    observe(
      "version",
      Option.getOrElse(result, () => ""),
    );
  },
  check: (_plan, observations, expected) => {
    const foundVerdict = checkField({
      observations,
      checkpoint: "found",
      law: "versionOfTag presence",
      expected: expected.found,
    });
    if (foundVerdict.kind === "violation") {
      return foundVerdict;
    }
    return checkField({
      observations,
      checkpoint: "version",
      law: "versionOfTag extracted version",
      expected: expected.version,
    });
  },
});
