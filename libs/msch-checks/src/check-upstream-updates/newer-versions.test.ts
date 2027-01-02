import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Order, pipe } from "effect";
import { array, constant, constantFrom, integer, oneof, record } from "fast-check";

import { newerVersions } from "./newer-versions.ts";

/** @hime5 msch.test.newer-versions.runs */
const RUNS = 100;

/** @hime5 msch.test.newer-versions.lowest */
const LOWEST = 0;

/** @hime5 msch.test.newer-versions.nothing */
const NOTHING = 0;

/** @hime5 msch.test.newer-versions.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.newer-versions.max-part */
const MAX_PART = 5;

/** @hime5 msch.test.newer-versions.max-pre */
const MAX_PRE = 12;

/** @hime5 msch.test.newer-versions.stable-rank */
const STABLE_RANK = 999;

/** @hime5 msch.test.newer-versions.max-candidates */
const MAX_CANDIDATES = 12;

/** @hime5 msch.test.newer-versions.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.newer-versions.authority */
const AUTHORITY = "libs/msch/src/check-upstream-updates/newer-versions.ts and repository#2281";

/** @hime5 msch.test.newer-versions.non-version-tags */
const NON_VERSION_TAGS: readonly string[] = ["nightly", "latest", "canary", "v1.2", "beta"];

/** @hime5 msch.test.newer-versions.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.newer-versions.semver-spec */
interface SemverSpec {
  readonly kind: "semver";
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly preRank: number;
}

/** @hime5 msch.test.newer-versions.invalid-spec */
interface InvalidSpec {
  readonly kind: "invalid";
  readonly raw: string;
}

/** @hime5 msch.test.newer-versions.candidate-spec */
type CandidateSpec = SemverSpec | InvalidSpec;

/** @hime5 msch.test.newer-versions.pre-rank-arb */
const preRankArb = oneof(constant(STABLE_RANK), integer({ min: LOWEST, max: MAX_PRE }));

/** @hime5 msch.test.newer-versions.semver-arb */
const semverArb = record({
  kind: constant("semver"),
  major: integer({ min: LOWEST, max: MAX_PART }),
  minor: integer({ min: LOWEST, max: MAX_PART }),
  patch: integer({ min: LOWEST, max: MAX_PART }),
  preRank: preRankArb,
});

/** @hime5 msch.test.newer-versions.invalid-arb */
const invalidArb = record({
  kind: constant("invalid"),
  raw: constantFrom(...NON_VERSION_TAGS),
});

/** @hime5 msch.test.newer-versions.candidate-arb */
const candidateArb = oneof(semverArb, invalidArb);

const formatSemver = (spec: SemverSpec): string => {
  const core = `${String(spec.major)}.${String(spec.minor)}.${String(spec.patch)}`;
  if (spec.preRank === STABLE_RANK) {
    return core;
  }
  return `${core}-rc.${String(spec.preRank)}`;
};

const formatCandidate = (spec: CandidateSpec): string => {
  if (spec.kind === "semver") {
    return formatSemver(spec);
  }
  return spec.raw;
};

const onlySemver = (spec: CandidateSpec): readonly SemverSpec[] => {
  if (spec.kind === "semver") {
    return [spec];
  }
  return [];
};

const semverOrder = Order.combineAll<SemverSpec>([
  Order.mapInput(Order.Number, (spec) => spec.major),
  Order.mapInput(Order.Number, (spec) => spec.minor),
  Order.mapInput(Order.Number, (spec) => spec.patch),
  Order.mapInput(Order.Number, (spec) => spec.preRank),
]);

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

oracleProperty({
  id: "msch.check-upstream-updates.newer-versions",
  owns: ["src/check-upstream-updates/newer-versions.ts#newerVersions"],
  law: {
    statement:
      "newerVersions returns valid semver candidates strictly greater than the reviewed version, including prereleases if and only if the reviewed version is a prerelease, sorted in ascending semver order.",
    authority: AUTHORITY,
    limits:
      "Evaluated on finite numeric semver tuples with optional -rc.<n> prereleases and non-semver tag strings.",
  },
  histories: {
    arbitrary: record({
      reviewed: semverArb,
      candidates: array(candidateArb, { minLength: LOWEST, maxLength: MAX_CANDIDATES }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const allowPre = plan.reviewed.preRank !== STABLE_RANK;
    const expected = pipe(
      plan.candidates,
      Arr.flatMap(onlySemver),
      Arr.filter(
        (item) =>
          semverOrder(item, plan.reviewed) > NOTHING && (allowPre || item.preRank === STABLE_RANK),
      ),
      Arr.sortWith((item) => item, semverOrder),
      Arr.map(formatSemver),
    );
    return { result: expected };
  },
  driver: (plan, observe) => {
    const reviewed = formatSemver(plan.reviewed);
    const candidates = pipe(plan.candidates, Arr.map(formatCandidate));
    observe("result", [...newerVersions(reviewed)(candidates)]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "newerVersions filtering and ordering",
      expected: expected.result,
    }),
});
