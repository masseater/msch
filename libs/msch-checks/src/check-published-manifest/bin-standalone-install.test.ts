import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Boolean as Bool, Option, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { hasPublishedBin, standaloneConflictsOf } from "./bin-standalone-install.ts";
import { normalizeSpecifier } from "./specifier-ranges.ts";
import type { StandaloneConstraint } from "./specifier-ranges.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.test.bin-standalone-install.runs */
const RUNS = 100;

/** @hime5 msch.test.bin-standalone-install.supplied */
const SUPPLIED = 0;

/** @hime5 msch.test.bin-standalone-install.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.bin-standalone-install.reported-once */
const REPORTED_ONCE = 1;

/** @hime5 msch.test.bin-standalone-install.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.bin-standalone-install.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.bin-standalone-install.bin-shape */
type BinShape = "none" | "empty-string" | "empty-record" | "string" | "record";

/** @hime5 msch.test.bin-standalone-install.bin-plan-arb */
const binPlanArb = record({
  topLevel: constantFrom<BinShape>("none", "empty-string", "empty-record", "string", "record"),
  publishConfig: constantFrom<BinShape>("none", "empty-string", "empty-record", "string", "record"),
});

/** @hime5 msch.test.bin-standalone-install.range-kind */
type RangeKind = "v41-tilde" | "v42-caret" | "v41-caret" | "v50-caret" | "invalid";

/** @hime5 msch.test.bin-standalone-install.conflict-plan-arb */
const conflictPlanArb = record({
  left: constantFrom<RangeKind>("v41-tilde", "v42-caret", "v41-caret", "v50-caret", "invalid"),
  right: constantFrom<RangeKind>("v41-tilde", "v42-caret", "v41-caret", "v50-caret", "invalid"),
  sameTarget: boolean(),
});

/** @hime5 msch.test.bin-standalone-install.specifier-kind */
type SpecifierKind =
  | "workspace-caret"
  | "workspace-tilde"
  | "workspace-star"
  | "workspace-range"
  | "catalog"
  | "plain";

/** @hime5 msch.test.bin-standalone-install.specifier-plan */
interface SpecifierPlan {
  readonly kind: SpecifierKind;
  readonly hasVersion: boolean;
  readonly ownScope: boolean;
}

/** @hime5 msch.test.bin-standalone-install.specifier-plan-arb */
const specifierPlanArb = record({
  kind: constantFrom<SpecifierKind>(
    "workspace-caret",
    "workspace-tilde",
    "workspace-star",
    "workspace-range",
    "catalog",
    "plain",
  ),
  hasVersion: boolean(),
  ownScope: boolean(),
});

/** @hime5 msch.test.bin-standalone-install.ranges */
const RANGES: Readonly<Record<RangeKind, string>> = {
  "v41-tilde": "~4.1.7",
  "v42-caret": "^4.2.1",
  "v41-caret": "^4.1.2",
  "v50-caret": "^5.0.0",
  invalid: "npm:@voidzero-dev/vite-plus-core@8.4.2000",
};

/** @hime5 msch.test.bin-standalone-install.disjoint-pairs */
const DISJOINT_PAIRS = new Set([
  "v41-tilde:v42-caret",
  "v42-caret:v41-tilde",
  "v41-tilde:v50-caret",
  "v50-caret:v41-tilde",
  "v42-caret:v50-caret",
  "v50-caret:v42-caret",
  "v41-caret:v50-caret",
  "v50-caret:v41-caret",
]);

/** @hime5 msch.test.bin-standalone-install.specifiers */
const SPECIFIERS: Readonly<Record<SpecifierKind, string>> = {
  "workspace-caret": "workspace:^",
  "workspace-tilde": "workspace:~",
  "workspace-star": "workspace:*",
  "workspace-range": "workspace:>=0.10.0",
  catalog: "catalog:",
  plain: "^4.1.2",
};

/** @hime5 msch.test.bin-standalone-install.expected-with-version */
const EXPECTED_WITH_VERSION: Readonly<Record<SpecifierKind, string>> = {
  "workspace-caret": "^0.13.2",
  "workspace-tilde": "~0.13.2",
  "workspace-star": "~0.13.2",
  "workspace-range": ">=0.10.0",
  catalog: "^0.13.2",
  plain: "^4.1.2",
};

/** @hime5 msch.test.bin-standalone-install.expected-without-version */
const EXPECTED_WITHOUT_VERSION: Readonly<Record<SpecifierKind, string>> = {
  "workspace-caret": "none",
  "workspace-tilde": "none",
  "workspace-star": "none",
  "workspace-range": ">=0.10.0",
  catalog: "none",
  plain: "^4.1.2",
};

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const binFieldOf = (shape: BinShape): Pick<PackageJson, "bin"> => {
  if (shape === "empty-string") {
    return { bin: "" };
  }
  if (shape === "empty-record") {
    return { bin: {} };
  }
  if (shape === "string") {
    return { bin: "./dist/cli.mjs" };
  }
  if (shape === "record") {
    return { bin: { tool: "./dist/cli.mjs" } };
  }
  return {};
};

const isPresentBin = (shape: BinShape): boolean => shape === "string" || shape === "record";

const expectedNormalized = ({ kind, hasVersion, ownScope }: SpecifierPlan): string =>
  Bool.match(hasVersion, {
    onTrue: () =>
      Bool.match(ownScope && kind === "catalog", {
        onTrue: () => EXPECTED_WITH_VERSION["workspace-star"],
        onFalse: () => EXPECTED_WITH_VERSION[kind],
      }),
    onFalse: () => EXPECTED_WITHOUT_VERSION[kind],
  });

oracleProperty({
  id: "msch.check-published-manifest.has-published-bin",
  owns: ["src/check-published-manifest/bin-standalone-install.ts#hasPublishedBin"],
  law: {
    statement:
      "hasPublishedBin returns true if and only if either top-level bin or publishConfig.bin declares a non-empty string or non-empty record.",
    authority: AUTHORITY,
    limits: "Evaluated on all combinations of empty, string, record, and absent bin fields.",
  },
  histories: { arbitrary: binPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({
    hasBin: isPresentBin(plan.topLevel) || isPresentBin(plan.publishConfig),
  }),
  driver: (plan, observe) => {
    const manifest: PackageJson = {
      name: "@r_masseater/tool",
      ...binFieldOf(plan.topLevel),
      publishConfig: binFieldOf(plan.publishConfig),
    };
    observe("hasBin", hasPublishedBin(manifest));
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "hasBin",
      "hasPublishedBin matches presence of bin entries",
      observedAt(observations, "hasBin"),
      expected.hasBin,
    ) ?? pass,
});

oracleProperty({
  id: "msch.check-published-manifest.standalone-conflicts-of",
  owns: ["src/check-published-manifest/bin-standalone-install.ts#standaloneConflictsOf"],
  law: {
    statement:
      "standaloneConflictsOf flags a pair of constraints on the same target if and only if both are valid semver ranges with an empty intersection, ignoring different targets and non-semver specifiers.",
    authority: AUTHORITY,
    limits:
      "Evaluated on pairs of constraints over ~4.1.7, ^4.2.1, ^4.1.2, ^5.0.0, and an npm alias specifier.",
  },
  histories: { arbitrary: conflictPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({
    conflictCount: Bool.match(plan.sameTarget && DISJOINT_PAIRS.has(`${plan.left}:${plan.right}`), {
      onTrue: () => REPORTED_ONCE,
      onFalse: () => SUPPLIED,
    }),
  }),
  driver: (plan, observe) => {
    const constraints: readonly StandaloneConstraint[] = [
      { requirer: "dep-a", listed: "dep-a", target: "effect", range: RANGES[plan.left] },
      {
        requirer: "dep-b",
        listed: "dep-b",
        target: Bool.match(plan.sameTarget, { onTrue: () => "effect", onFalse: () => "other" }),
        range: RANGES[plan.right],
      },
    ];
    observe("conflictCount", standaloneConflictsOf(constraints).length);
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "conflictCount",
      "standaloneConflictsOf reports exact disjoint range pairs",
      observedAt(observations, "conflictCount"),
      expected.conflictCount,
    ) ?? pass,
});

oracleProperty({
  id: "msch.check-published-manifest.normalize-specifier",
  owns: ["src/check-published-manifest/specifier-ranges.ts#normalizeSpecifier"],
  law: {
    statement:
      "normalizeSpecifier resolves workspace:^, workspace:~, workspace:*, and catalog: using the installed version when present, writes workspace:* and, for a target of the requirer's own scope, catalog: as ~ as msch publish does, strips workspace: from explicit ranges, and returns plain specifiers unchanged.",
    authority: AUTHORITY,
    limits:
      "Evaluated on all workspace/catalog/plain specifier forms with and without an installed version.",
  },
  histories: { arbitrary: specifierPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({ normalized: expectedNormalized(plan) }),
  driver: (plan, observe) => {
    const version = Bool.match(plan.hasVersion, {
      onTrue: () => Option.some("0.13.2"),
      onFalse: () => Option.none<string>(),
    });
    const result = pipe(
      normalizeSpecifier(SPECIFIERS[plan.kind], version, plan.ownScope),
      Option.getOrElse(() => "none"),
    );
    observe("normalized", result);
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "normalized",
      "normalizeSpecifier resolves workspace and catalog protocols",
      observedAt(observations, "normalized"),
      expected.normalized,
    ) ?? pass,
});
