import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { Effect } from "effect";
import { constantFrom, record, uniqueArray } from "fast-check";
import type { UserConfig } from "vite-plus";
import type { OxlintOverride } from "vite-plus/lint";

import { assembledFrom } from "./repository-config.ts";
import type { CargoOptions } from "./repository-tasks/index.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

const configOf = (options: Parameters<typeof assembledFrom>[0]): UserConfig =>
  assembledFrom(options).config;

/** @hime5 msch.test.repository-oracles.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-oracles.vacant */
const VACANT = 0;

/** @hime5 msch.test.repository-oracles.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.repository-oracles.overrides-per-workspace */
const OVERRIDES_PER_WORKSPACE = 4;

/** @hime5 msch.test.repository-oracles.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.repository-oracles.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-oracles.workspaces */
const WORKSPACES: readonly string[] = ["libs/kit", "libs/app", "apps/web"];

/** @hime5 msch.test.repository-oracles.base-workspace */
const WORKSPACE: WorkspaceSettings = {
  lint: {
    overrides: [],
    oracles: [],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: ["apps/web/src/app/worker.ts"],
    siteEntries: ["apps/docs/src/app/entry.server.ts"],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
    mods: [],
  },
  members: ["apps/web", "libs/kit"],
  plugins: [],
  packagedPlugins: [],
  crates: [],
  ignoredDirectories: [{ pattern: "!**/dist", base: "workspace" }],
  testProjects: [{ root: "apps/web", test: { name: "apps/web" } }],
  tasks: { verify: ["web#verify"], test: ["web#test"], native: [] },
  indexSkill: Option.none(),
  files: [],
  fallow: [],
};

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

const hasOracleRule = (rules: unknown): boolean =>
  Predicate.isReadonlyObject(rules) &&
  pipe(Rec.keys(rules), Arr.some(Str.startsWith("msch-oracle/")));

const oracleOverridesOf = (oracles: readonly string[]): readonly OxlintOverride[] => {
  const built = configOf({
    workspace: { ...WORKSPACE, lint: { ...WORKSPACE.lint, oracles } },
    cargo: Option.none<CargoOptions>(),
    units: [{ name: ".", paths: ["README.md"] }],
    given: {},
    compat: { workspaces: [], inCi: false },
    treeShaking: [],
    workflows: true,
    manifests: Option.none(),
  });
  const overrides = pipe(
    Option.fromNullishOr(built.lint),
    Option.flatMap(({ overrides: list }) => Option.fromNullishOr(list)),
    Option.getOrElse((): readonly OxlintOverride[] => []),
  );
  return pipe(
    overrides,
    Arr.filter(({ rules }) => hasOracleRule(rules)),
  );
};

/** @hime5 msch.test.repository-oracles.oracles-arb */
const oraclesArb = uniqueArray(constantFrom(...WORKSPACES));

oracleProperty({
  id: "msch.repository-oracles.per-workspace-overrides",
  owns: ["src/repository-config/repository-lint.ts#lintOf"],
  law: {
    statement:
      "assembledFrom injects exactly four msch-oracle lint overrides per opted-in workspace (no-test-exports-or-imports, probe-form, 7 pure oracle rules including no-boundary-in-oracle-test on *.test.{ts,tsx}, and require-boundary-witness on *.boundary.test.{ts,tsx}) and zero when no workspace opts in.",
    authority: AUTHORITY,
    limits: "Evaluated over all subsets of three sample workspace paths.",
  },
  histories: {
    arbitrary: record({
      oracles: oraclesArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    overrideCount: plan.oracles.length * OVERRIDES_PER_WORKSPACE,
    allWorkspacesCovered: true,
    emptyHasNone: plan.oracles.length === VACANT,
  }),
  driver: (plan, observe) => {
    const overrides = oracleOverridesOf(plan.oracles);
    const allCovered = pipe(
      plan.oracles,
      Arr.every(
        (dir) =>
          pipe(
            overrides,
            Arr.some(
              ({ files, rules }) =>
                Arr.contains(files, `${dir}/src/**/*.test.{ts,tsx}`) &&
                Predicate.isReadonlyObject(rules) &&
                rules["msch-oracle/no-boundary-in-oracle-test"] === "error",
            ),
          ) &&
          pipe(
            overrides,
            Arr.some(({ files }) => Arr.contains(files, `${dir}/src/**/*.boundary.test.{ts,tsx}`)),
          ),
      ),
    );
    observe("result", {
      overrideCount: overrides.length,
      allWorkspacesCovered: allCovered,
      emptyHasNone: overrides.length === VACANT,
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "msch-oracle override injection per opted-in workspace", expected),
});
