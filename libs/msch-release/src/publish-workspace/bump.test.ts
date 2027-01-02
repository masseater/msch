import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, boolean, constant, constantFrom, integer, oneof, record } from "fast-check";

import { bumpOf, nextVersion, strongestOf } from "./bump.ts";
import type { Bump } from "./bump.ts";
import { isRelease, raiseBase, releaseBefore } from "./release-range.ts";

/** @hime5 msch.test.bump.runs */
const RUNS = 100;

/** @hime5 msch.test.bump.lowest */
const LOWEST = 0;

/** @hime5 msch.test.bump.placeholder-part */
const PLACEHOLDER_PART = 0;

/** @hime5 msch.test.bump.vacant */
const VACANT = 0;

/** @hime5 msch.test.bump.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.bump.near-part */
const NEAR_PART = 1;

/** @hime5 msch.test.bump.step */
const STEP = 1;

/** @hime5 msch.test.bump.stable-major */
const STABLE_MAJOR = 1;

/** @hime5 msch.test.bump.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.bump.max-bumps */
const MAX_BUMPS = 8;

/** @hime5 msch.test.bump.max-major */
const MAX_MAJOR = 20;

/** @hime5 msch.test.bump.max-minor */
const MAX_MINOR = 200;

/** @hime5 msch.test.bump.max-patch */
const MAX_PATCH = 50;

/** @hime5 msch.test.bump.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.bump.commit-kind */
type CommitKind = "feat" | "fix" | "refactor" | "chore" | "plain" | "revert";

/** @hime5 msch.test.bump.version-kind */
type VersionKind = "stable" | "prerelease" | "invalid";

/** @hime5 msch.test.bump.field-check */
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

const optionLabel = (value: Option.Option<string>): string =>
  pipe(
    value,
    Option.getOrElse(() => "none"),
  );

/** @hime5 msch.test.bump.bump-arb */
const bumpArb = constantFrom<Bump>("patch", "minor", "major");

/** @hime5 msch.test.bump.commit-plan-arb */
const commitPlanArb = record({
  kind: constantFrom<CommitKind>("feat", "fix", "refactor", "chore", "plain", "revert"),
  scope: constantFrom("", "msch", "msch,mdlct", "shared"),
  bang: boolean(),
  breakingFooter: boolean(),
  breakingMention: boolean(),
  subject: constantFrom("add a check (#1)", "read the base", "drop consumers", "Update everything"),
});

/** @hime5 msch.test.bump.strongest-plan-arb */
const strongestPlanArb = record({
  bumps: array(bumpArb, { minLength: LOWEST, maxLength: MAX_BUMPS }),
});

/** @hime5 msch.test.bump.version-plan-arb */
const versionPlanArb = record({
  kind: constantFrom<VersionKind>("stable", "prerelease", "invalid"),
  major: integer({ min: LOWEST, max: MAX_MAJOR }),
  minor: integer({ min: LOWEST, max: MAX_MINOR }),
  patch: integer({ min: LOWEST, max: MAX_PATCH }),
  bump: bumpArb,
});

/** @hime5 msch.test.bump.max-published */
const MAX_PUBLISHED = 6;

/** @hime5 msch.test.bump.base-plan-arb */
const basePlanArb = record({
  version: versionPlanArb,
  published: array(versionPlanArb, { minLength: LOWEST, maxLength: MAX_PUBLISHED }),
});

/** @hime5 msch.test.bump.max-near */
const MAX_NEAR = 2;

/** @hime5 msch.test.bump.near-version-arb */
const nearVersionArb = record({
  kind: constantFrom<VersionKind>("stable", "prerelease", "invalid"),
  major: integer({ min: LOWEST, max: NEAR_PART }),
  minor: integer({ min: LOWEST, max: NEAR_PART }),
  patch: integer({ min: LOWEST, max: MAX_NEAR }),
  bump: bumpArb,
});

/** @hime5 msch.test.bump.near-plan-arb */
const nearPlanArb = record({
  version: nearVersionArb,
  published: array(nearVersionArb, { minLength: LOWEST, maxLength: MAX_PUBLISHED }),
});

/** @hime5 msch.test.bump.placeholder-arb */
const placeholderArb = record({
  kind: constantFrom<VersionKind>("stable", "prerelease"),
  major: constant(PLACEHOLDER_PART),
  minor: constant(PLACEHOLDER_PART),
  patch: constant(PLACEHOLDER_PART),
  bump: bumpArb,
});

/** @hime5 msch.test.bump.placeholder-plan-arb */
const placeholderPlanArb = record({
  version: placeholderArb,
  published: array(placeholderArb, { minLength: LOWEST, maxLength: MAX_PUBLISHED }),
});

/** @hime5 msch.test.bump.base-plan */
interface BasePlan {
  readonly version: VersionPlan;
  readonly published: readonly VersionPlan[];
}

/** @hime5 msch.test.bump.commit-plan */
interface CommitPlan {
  readonly kind: CommitKind;
  readonly scope: string;
  readonly bang: boolean;
  readonly breakingFooter: boolean;
  readonly breakingMention: boolean;
  readonly subject: string;
}

const scopePartOf = (scope: string): string => {
  if (scope.length > VACANT) {
    return `(${scope})`;
  }
  return "";
};

const flagPartOf = (enabled: boolean, text: string): string => {
  if (enabled) {
    return text;
  }
  return "";
};

const formatCommit = ({
  kind,
  scope,
  bang,
  breakingFooter,
  breakingMention,
  subject,
}: CommitPlan): string => {
  const footer = `${flagPartOf(breakingMention, "\n\nThis is no BREAKING CHANGE: the entry stays")}${flagPartOf(breakingFooter, "\n\nBREAKING CHANGE: the entry moved")}`;
  if (kind === "plain") {
    return `${subject}${footer}`;
  }
  const scopePart = scopePartOf(scope);
  const bangPart = flagPartOf(bang, "!");
  if (kind === "revert") {
    return `Revert "feat${scopePart}${bangPart}: ${subject}"${footer}`;
  }
  return `${kind}${scopePart}${bangPart}: ${subject}${footer}`;
};

const expectedBump = ({ kind, bang, breakingFooter }: CommitPlan): Bump => {
  if (breakingFooter || (kind !== "plain" && kind !== "revert" && bang)) {
    return "major";
  }
  if (kind === "feat") {
    return "minor";
  }
  return "patch";
};

const expectedStrongest = (bumps: readonly Bump[]): string => {
  if (Arr.isReadonlyArrayEmpty(bumps)) {
    return "none";
  }
  if (Arr.contains(bumps, "major")) {
    return "major";
  }
  if (Arr.contains(bumps, "minor")) {
    return "minor";
  }
  return "patch";
};

/** @hime5 msch.test.bump.version-plan */
interface VersionPlan {
  readonly kind: VersionKind;
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly bump: Bump;
}

const formatVersion = ({ kind, major, minor, patch }: VersionPlan): string => {
  if (kind === "invalid") {
    return "next";
  }
  const base = `${String(major)}.${String(minor)}.${String(patch)}`;
  if (kind === "prerelease") {
    return `${base}-beta.1`;
  }
  return base;
};

const isAbove = (left: VersionPlan, right: VersionPlan): boolean => {
  if (left.major !== right.major) {
    return left.major > right.major;
  }
  if (left.minor !== right.minor) {
    return left.minor > right.minor;
  }
  if (left.patch !== right.patch) {
    return left.patch > right.patch;
  }
  return left.kind === "stable" && right.kind === "prerelease";
};

const isPlaceholder = ({ major, minor, patch }: VersionPlan): boolean =>
  major === PLACEHOLDER_PART && minor === PLACEHOLDER_PART && patch === PLACEHOLDER_PART;

const isReleasePlan = (plan: VersionPlan): boolean =>
  plan.kind === "stable" && !isPlaceholder(plan);

const expectedBefore = ({ version, published }: BasePlan): string => {
  const below = pipe(
    published,
    Arr.filter((entry) => isReleasePlan(entry) && isAbove(version, entry)),
  );
  const highest = pipe(
    below,
    Arr.findFirst(
      (entry) =>
        !pipe(
          below,
          Arr.some((other) => isAbove(other, entry)),
        ),
    ),
    Option.filter(() => isReleasePlan(version)),
    Option.map(formatVersion),
  );
  return optionLabel(highest);
};

const expectedBase = ({ version, published }: BasePlan): string => {
  if (version.kind === "invalid") {
    return formatVersion(version);
  }
  let highest = version;
  for (const entry of published) {
    if (entry.kind === "stable" && isAbove(entry, highest)) {
      highest = entry;
    }
  }
  if (highest === version) {
    return formatVersion(version);
  }
  return formatVersion(highest);
};

const expectedNextVersion = ({ kind, major, minor, patch, bump }: VersionPlan): string => {
  if (kind !== "stable") {
    return "none";
  }
  if (bump === "patch") {
    return `${String(major)}.${String(minor)}.${String(patch + STEP)}`;
  }
  if (bump === "major" && major >= STABLE_MAJOR) {
    return `${String(major + STEP)}.0.0`;
  }
  return `${String(major)}.${String(minor + STEP)}.0`;
};

oracleProperty({
  id: "msch.publish-workspace.bump-of",
  owns: ["src/publish-workspace/bump.ts#bumpOf"],
  law: {
    statement:
      "bumpOf classifies breaking Conventional Commits or BREAKING CHANGE footers as major, non-breaking feat commits as minor, and all other commits as patch, reading the type only from the start of the header and BREAKING CHANGE only at the start of a line, so a GitHub revert of a feat and a body that mentions BREAKING CHANGE mid-line stay patch.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated Conventional Commit, GitHub revert and plain-subject commit messages, with and without a mid-line BREAKING CHANGE mention.",
  },
  histories: {
    arbitrary: commitPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ bump: expectedBump(plan) }),
  driver: (plan, observe) => {
    observe("bump", bumpOf(formatCommit(plan)));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "bump",
      law: "bumpOf classification",
      expected: expected.bump,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.strongest-of",
  owns: ["src/publish-workspace/bump.ts#strongestOf"],
  law: {
    statement:
      "strongestOf returns none for an empty list and otherwise returns the highest-precedence bump under patch < minor < major.",
    authority: AUTHORITY,
    limits: "Evaluated on finite sequences of up to 8 bumps.",
  },
  histories: {
    arbitrary: strongestPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ strongest: expectedStrongest(plan.bumps) }),
  driver: (plan, observe) => {
    observe("strongest", optionLabel(strongestOf(plan.bumps)));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "strongest",
      law: "strongestOf maximum bump",
      expected: expected.strongest,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.next-version",
  owns: ["src/publish-workspace/bump.ts#nextVersion"],
  law: {
    statement:
      "nextVersion increments stable semver strings by patch, minor, or major (clamping major bumps on 0.x to minor) and returns none for prereleases and invalid versions.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated 0.x and >=1.x stable versions, beta prereleases, and invalid strings.",
  },
  histories: {
    arbitrary: versionPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ next: expectedNextVersion(plan) }),
  driver: (plan, observe) => {
    const version = formatVersion(plan);
    const next = nextVersion(version, plan.bump);
    observe("next", optionLabel(next));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "next",
      law: "nextVersion semver increment",
      expected: expected.next,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.raise-base",
  owns: ["src/publish-workspace/release-range.ts#raiseBase"],
  law: {
    statement:
      "raiseBase returns the highest of the manifest version and the stable versions already on npm, ignoring prereleases and invalid strings, and returns an invalid manifest version unchanged, so a release never proposes a version that npm already holds.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated stable, prerelease and invalid manifest versions against up to six published versions of the same kinds, apart from each other, close together or all at the placeholder 0.0.0.",
  },
  histories: {
    arbitrary: oneof(basePlanArb, nearPlanArb, placeholderPlanArb),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ base: expectedBase(plan) }),
  driver: (plan, observe) => {
    const published = pipe(plan.published, Arr.map(formatVersion));
    observe("base", raiseBase(formatVersion(plan.version), published));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "base",
      law: "raiseBase highest published release",
      expected: expected.base,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.is-release",
  owns: ["src/publish-workspace/release-range.ts#isRelease"],
  law: {
    statement:
      "isRelease holds for every stable version above 0.0.0 and for nothing else, so the placeholder 0.0.0 that reserves a name on npm, a prerelease and an invalid string never count as a release.",
    authority: AUTHORITY,
    limits: "Evaluated on generated stable, prerelease and invalid versions, 0.0.0 included.",
  },
  histories: {
    arbitrary: nearVersionArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ release: isReleasePlan(plan) }),
  driver: (plan, observe) => {
    observe("release", isRelease(formatVersion(plan)));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "release",
      law: "isRelease stable version above the placeholder",
      expected: expected.release,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.release-before",
  owns: ["src/publish-workspace/release-range.ts#releaseBefore"],
  law: {
    statement:
      "releaseBefore returns the highest release on npm below the given release, and none when there is none or the given version is not a release itself, so the changes of a version start where the version before it ended.",
    authority: AUTHORITY,
    limits:
      "Evaluated on versions that lie close together, prereleases, invalid strings and 0.0.0 included, against up to six published versions of the same kinds.",
  },
  histories: {
    arbitrary: nearPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ before: expectedBefore(plan) }),
  driver: (plan, observe) => {
    const published = pipe(plan.published, Arr.map(formatVersion));
    const before = releaseBefore(formatVersion(plan.version), published);
    observe("before", optionLabel(before));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "before",
      law: "releaseBefore highest release below the version",
      expected: expected.before,
    }),
});
