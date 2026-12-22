import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import type { Dependency } from "./declared-dependencies.ts";
import { checkDependencies } from "./dependency-rules.ts";
import type { AllowedDependencies, DependencyRules } from "./settings.ts";

/** @hime5 msch.test.dependency-rules.runs */
const RUNS = 100;

/** @hime5 msch.test.dependency-rules.one */
const ONE = 1;

/** @hime5 msch.test.dependency-rules.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.dependency-rules.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.dependency-rules.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.dependency-rules.version-plan */
interface VersionPlan {
  readonly standaloneSpec: string;
  readonly standaloneField: string;
  readonly otherSpec: string;
  readonly peerLeft: string;
  readonly peerRight: string;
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

const manifestOf = (workspace: string): string => {
  if (workspace === ".") {
    return "package.json";
  }
  return `${workspace}/package.json`;
};

const packageNameFor = (isBannedPkg: boolean): string => {
  if (isBannedPkg) {
    return "@opentelemetry/sdk-node";
  }
  return "effect";
};

const allowedMapFor = (
  allowRoot: boolean,
  allowOtlpDevOnly: boolean,
): Readonly<Record<string, AllowedDependencies>> => {
  const entries: [string, AllowedDependencies][] = [];
  if (allowRoot) {
    entries.push([
      "root exports test spans",
      { workspaces: ["."], dependencies: ["@opentelemetry/sdk-*"] },
    ]);
  }
  if (allowOtlpDevOnly) {
    entries.push([
      "otlp dev test",
      {
        workspaces: ["libs/vitest-otlp"],
        dependencies: ["@opentelemetry/sdk-*"],
        fields: ["devDependencies"],
      },
    ]);
  }
  return Rec.fromEntries(entries);
};

const expectedExactRules = (plan: VersionPlan): readonly string[] => {
  if (plan.standaloneField === "dependencies" && plan.standaloneSpec !== "2.1.1") {
    return ["exact-dependencies"];
  }
  return [];
};

const expectedMismatchRules = (plan: VersionPlan): readonly string[] => {
  const compared: string[] = [];
  if (plan.standaloneField !== "dependencies") {
    compared.push(plan.standaloneSpec);
  }
  if (plan.otherSpec !== "workspace:*") {
    compared.push(plan.otherSpec);
  }
  if (new Set(compared).size > ONE) {
    return ["same-specifier", "same-specifier"];
  }
  return [];
};

const expectedPeerRules = (plan: VersionPlan): readonly string[] => {
  if (plan.peerLeft === "^1.0.0" && plan.peerRight === "^2.0.0") {
    return ["peer-ranges", "peer-ranges"];
  }
  return [];
};

oracleProperty({
  id: "msch.dependency-rules.banned-and-allowed",
  owns: ["src/check-dependencies/dependency-rules.ts#checkDependencies"],
  law: {
    statement:
      "checkDependencies reports every dependency matching a banned glob unless exempted by an allowed rule matching its workspace (including '.' for root), package glob, and optional field list.",
    authority: AUTHORITY,
    limits: "Evaluated on scoped banned/allowed package pairs across root and nested workspaces.",
  },
  histories: {
    arbitrary: record({
      workspace: constantFrom(".", "libs/vitest-otlp", "apps/web"),
      field: constantFrom("dependencies", "devDependencies"),
      isBannedPkg: boolean(),
      allowRoot: boolean(),
      allowOtlpDevOnly: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const manifest = manifestOf(plan.workspace);
    const exempted =
      (plan.allowRoot && plan.workspace === ".") ||
      (plan.allowOtlpDevOnly &&
        plan.workspace === "libs/vitest-otlp" &&
        plan.field === "devDependencies");
    if (!plan.isBannedPkg || exempted) {
      return [];
    }
    return [
      {
        rule: "banned",
        file: manifest,
        message: `${plan.field}.@opentelemetry/sdk-node is banned: use auto-instrumentation`,
      },
    ];
  },
  driver: (plan, observe) => {
    const rules: DependencyRules = {
      banned: { "use auto-instrumentation": ["@opentelemetry/sdk-*"] },
      allowed: allowedMapFor(plan.allowRoot, plan.allowOtlpDevOnly),
    };
    const dep: Dependency = {
      manifest: manifestOf(plan.workspace),
      field: plan.field,
      name: packageNameFor(plan.isBannedPkg),
      specifier: "1.0.0",
    };
    observe("findings", checkDependencies(rules, [dep]));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "findings",
      law: "banned and allowed dependency rules",
      expected,
    }),
});

oracleProperty({
  id: "msch.dependency-rules.exact-and-version-consistency",
  owns: ["src/check-dependencies/dependency-rules.ts#checkDependencies"],
  law: {
    statement:
      "Standalone workspaces in exactDependencies require exact semver in dependencies (excluded from same-specifier comparison), non-peer dependencies with differing non-workspace specifiers report same-specifier, and peerDependencies report peer-ranges if and only if their semver ranges are disjoint.",
    authority: AUTHORITY,
    limits: "Evaluated over exact, ranged, catalog, workspace, and peer semver specifiers.",
  },
  histories: {
    arbitrary: record({
      standaloneSpec: constantFrom("2.1.1", "^2.1.1", "catalog:"),
      standaloneField: constantFrom("dependencies", "devDependencies"),
      otherSpec: constantFrom("2.1.1", "3.0.0", "workspace:*"),
      peerLeft: constantFrom(">=1.4.0", "^1.0.0"),
      peerRight: constantFrom("^1.5.0", "^2.0.0"),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => [
    ...expectedExactRules(plan),
    ...expectedMismatchRules(plan),
    ...expectedPeerRules(plan),
  ],
  driver: (plan, observe) => {
    const rules: DependencyRules = {
      exactDependencies: { "read as a git dependency": ["libs/ui"] },
    };
    const deps: readonly Dependency[] = [
      {
        manifest: "libs/ui/package.json",
        field: plan.standaloneField,
        name: "effect",
        specifier: plan.standaloneSpec,
      },
      {
        manifest: "apps/web/package.json",
        field: "dependencies",
        name: "effect",
        specifier: plan.otherSpec,
      },
      {
        manifest: "libs/a/package.json",
        field: "peerDependencies",
        name: "vite-plus",
        specifier: plan.peerLeft,
      },
      {
        manifest: "libs/b/package.json",
        field: "peerDependencies",
        name: "vite-plus",
        specifier: plan.peerRight,
      },
    ];
    const observedRules = pipe(
      checkDependencies(rules, deps),
      Arr.map(({ rule }) => rule),
    );
    observe("rules", observedRules);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "rules",
      law: "exact-dependencies, same-specifier, and peer-ranges findings",
      expected,
    }),
});
