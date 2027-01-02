import type { registryRelease } from "@r_masseater/msch-workspace/registry-releases";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import type { Effect } from "effect";
import { constantFrom, integer, record } from "fast-check";

import type { ExitCondition } from "./exit-condition.ts";
import { isMet } from "./met-exits.ts";

type Release = Effect.Success<ReturnType<typeof registryRelease>>;

/** @hime5 msch.test.met-exits.runs */
const RUNS = 100;

/** @hime5 msch.test.met-exits.lowest */
const LOWEST = 0;

/** @hime5 msch.test.met-exits.same-version */
const SAME_VERSION = 0;

/** @hime5 msch.test.met-exits.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.met-exits.step */
const STEP = 1;

/** @hime5 msch.test.met-exits.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.met-exits.closed-issue */
const CLOSED_ISSUE = 1;

/** @hime5 msch.test.met-exits.max-version-part */
const MAX_VERSION_PART = 5;

/** @hime5 msch.test.met-exits.max-prerelease-num */
const MAX_PRERELEASE_NUM = 9;

/** @hime5 msch.test.met-exits.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.met-exits.authority */
const AUTHORITY = "libs/msch/AGENTS.md, repository#2281 Section 4, and repository#2342";

/** @hime5 msch.test.met-exits.standard-channels */
const STANDARD_CHANNELS: readonly string[] = ["alpha", "beta", "rc"];

/** @hime5 msch.test.met-exits.canary-tags */
const CANARY_TAGS: readonly string[] = [
  "pipeline-v2-test",
  "canary.1",
  "pr-42",
  "experimental.0",
  "dev.20261211",
];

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

const compareTuple = (
  [leftMajor, leftMinor, leftPatch]: readonly [number, number, number],
  [rightMajor, rightMinor, rightPatch]: readonly [number, number, number],
): number => {
  if (leftMajor !== rightMajor) {
    return leftMajor - rightMajor;
  }
  if (leftMinor !== rightMinor) {
    return leftMinor - rightMinor;
  }
  return leftPatch - rightPatch;
};

/** @hime5 msch.test.met-exits.version-part-arb */
const versionPartArb = integer({ min: LOWEST, max: MAX_VERSION_PART });

const publishedCondition = (range: string): ExitCondition => ({
  kind: "published",
  registry: "npm",
  name: "pkg",
  range,
});

const releaseWith = (versions: readonly string[]): Release => ({
  versions,
  latestDependencies: {},
});

oracleProperty({
  id: "msch.met-exits.published-stable-monotonicity",
  owns: ["src/check-upstream-exits/met-exits.ts#isMet"],
  law: {
    statement:
      "For stable semver versions, isMet on a >= range matches lexicographic (major, minor, patch) ordering and is monotonic under version bumps.",
    authority: AUTHORITY,
    limits: "Evaluated on finite non-negative (major, minor, patch) triples up to 5.",
  },
  histories: {
    arbitrary: record({
      major: versionPartArb,
      minor: versionPartArb,
      patch: versionPartArb,
      targetMajor: versionPartArb,
      targetMinor: versionPartArb,
      targetPatch: versionPartArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const met =
      compareTuple(
        [plan.major, plan.minor, plan.patch],
        [plan.targetMajor, plan.targetMinor, plan.targetPatch],
      ) >= SAME_VERSION;
    const bumpedMet =
      compareTuple(
        [plan.major, plan.minor, plan.patch + STEP],
        [plan.targetMajor, plan.targetMinor, plan.targetPatch],
      ) >= SAME_VERSION;
    return { met, bumpedMet, monotonic: !met || bumpedMet };
  },
  driver: (plan, observe) => {
    const version = `${String(plan.major)}.${String(plan.minor)}.${String(plan.patch)}`;
    const bumped = `${String(plan.major)}.${String(plan.minor)}.${String(plan.patch + STEP)}`;
    const condition = publishedCondition(
      `>=${String(plan.targetMajor)}.${String(plan.targetMinor)}.${String(plan.targetPatch)}`,
    );
    const met = isMet(releaseWith([version]))(condition);
    const bumpedMet = isMet(releaseWith([bumped]))(condition);
    observe("result", { met, bumpedMet, monotonic: !met || bumpedMet });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "stable >= ordering and monotonicity", expected),
});

oracleProperty({
  id: "msch.met-exits.published-prerelease-channel-isolation",
  owns: [
    "src/check-upstream-exits/met-exits.ts#isMet",
    "src/check-upstream-exits/met-exits.ts#satisfiesPublishedRange",
  ],
  law: {
    statement:
      "Arbitrary canary or test prerelease tags never satisfy stable, lower-tuple (>prev), numeric-prerelease (>=X-0), or standard-channel (>=X-beta.0 and >X-beta.N) ranges, while matching only their own channel; standard channels progress monotonically (alpha < beta < rc < stable) and never match stable ranges on lower tuples.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated release tuples with standard channels and arbitrary canary tags.",
  },
  histories: {
    arbitrary: record({
      major: integer({ min: AT_LEAST, max: MAX_VERSION_PART }),
      minor: versionPartArb,
      patch: versionPartArb,
      channel: constantFrom(...STANDARD_CHANNELS),
      ordinal: integer({ min: LOWEST, max: MAX_PRERELEASE_NUM }),
      canaryTag: constantFrom(...CANARY_TAGS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    canaryMeetsStable: false,
    canaryMeetsLowerStable: false,
    canaryMeetsZero: false,
    canaryMeetsBeta: false,
    canaryMeetsStrictBeta: false,
    canaryMeetsSelf: true,
    standardMeetsStable: false,
    standardMeetsLowerStable: false,
    standardMeetsZero: true,
    standardMeetsBeta: plan.channel === "beta" || plan.channel === "rc",
    standardMeetsStrictBeta: plan.channel === "rc",
    nextStandardMeetsStrictBeta: plan.channel === "beta" || plan.channel === "rc",
    stableMeetsAll: true,
  }),
  driver: (plan, observe) => {
    const base = `${String(plan.major)}.${String(plan.minor)}.${String(plan.patch)}`;
    const canaryVersion = `${base}-${plan.canaryTag}`;
    const ranges = {
      stable: publishedCondition(`>=${base}`),
      lowerStable: publishedCondition(
        `>${String(plan.major - STEP)}.${String(plan.minor)}.${String(plan.patch)}`,
      ),
      zero: publishedCondition(`>=${base}-0`),
      beta: publishedCondition(`>=${base}-beta.0`),
      strictBeta: publishedCondition(`>${base}-beta.${String(plan.ordinal)}`),
      canary: publishedCondition(`>=${canaryVersion}`),
    };
    const canary = isMet(releaseWith([canaryVersion]));
    const standard = isMet(releaseWith([`${base}-${plan.channel}.${String(plan.ordinal)}`]));
    const nextStandard = isMet(
      releaseWith([`${base}-${plan.channel}.${String(plan.ordinal + STEP)}`]),
    );
    const stable = isMet(releaseWith([base]));
    observe("result", {
      canaryMeetsStable: canary(ranges.stable),
      canaryMeetsLowerStable: canary(ranges.lowerStable),
      canaryMeetsZero: canary(ranges.zero),
      canaryMeetsBeta: canary(ranges.beta),
      canaryMeetsStrictBeta: canary(ranges.strictBeta),
      canaryMeetsSelf: canary(ranges.canary),
      standardMeetsStable: standard(ranges.stable),
      standardMeetsLowerStable: standard(ranges.lowerStable),
      standardMeetsZero: standard(ranges.zero),
      standardMeetsBeta: standard(ranges.beta),
      standardMeetsStrictBeta: standard(ranges.strictBeta),
      nextStandardMeetsStrictBeta: nextStandard(ranges.strictBeta),
      stableMeetsAll:
        stable(ranges.stable) &&
        stable(ranges.lowerStable) &&
        stable(ranges.zero) &&
        stable(ranges.beta) &&
        stable(ranges.strictBeta) &&
        stable(ranges.canary),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "prerelease channel isolation and monotonicity", expected),
});

oracleProperty({
  id: "msch.met-exits.declares-and-non-registry",
  owns: ["src/check-upstream-exits/met-exits.ts#isMet"],
  law: {
    statement:
      "isMet evaluates drops/allows/requires against latestDependencies and always returns false for unused and closed conditions.",
    authority: AUTHORITY,
    limits: "Evaluated on generated major version ranges for declared dependencies.",
  },
  histories: {
    arbitrary: record({
      declaredMajor: integer({ min: AT_LEAST, max: MAX_VERSION_PART }),
      requiredMajor: integer({ min: AT_LEAST, max: MAX_VERSION_PART }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    dropsDeclared: false,
    dropsAbsent: true,
    allowsRequired: plan.declaredMajor >= plan.requiredMajor,
    requiresExact: plan.declaredMajor >= plan.requiredMajor,
    unusedMet: false,
    closedMet: false,
  }),
  driver: (plan, observe) => {
    const check = isMet({
      versions: ["1.0.0"],
      latestDependencies: {
        dep: `^${String(plan.declaredMajor)}.0.0`,
        exact: `${String(plan.declaredMajor)}.0.0`,
      },
    });
    const range = `>=${String(plan.requiredMajor)}.0.0`;
    observe("result", {
      dropsDeclared: check({
        kind: "declares",
        registry: "npm",
        name: "pkg",
        relation: "drops",
        dependency: "dep",
        range: "",
      }),
      dropsAbsent: check({
        kind: "declares",
        registry: "npm",
        name: "pkg",
        relation: "drops",
        dependency: "missing",
        range: "",
      }),
      allowsRequired: check({
        kind: "declares",
        registry: "npm",
        name: "pkg",
        relation: "allows",
        dependency: "dep",
        range,
      }),
      requiresExact: check({
        kind: "declares",
        registry: "npm",
        name: "pkg",
        relation: "requires",
        dependency: "exact",
        range,
      }),
      unusedMet: check({ kind: "unused" }),
      closedMet: check({ kind: "closed", owner: "owner", repo: "repo", number: CLOSED_ISSUE }),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "declares relations and non-registry conditions", expected),
});
