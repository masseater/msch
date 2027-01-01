import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Record as Rec, pipe } from "effect";
import type { Effect } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { PLUGIN_DEPENDENCIES, dependencyRulesOf } from "./repository-dependencies.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.test.repository-dependencies.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-dependencies.one */
const ONE = 1;

/** @hime5 msch.test.repository-dependencies.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.repository-dependencies.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-dependencies.runtime-fields */
const RUNTIME_FIELDS: readonly string[] = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
];

/** @hime5 msch.test.repository-dependencies.workspaces */
const WORKSPACES: readonly string[] = ["apps/web", "libs/kit", "apps/cli"];

/** @hime5 msch.test.repository-dependencies.base-workspace */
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
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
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

const pluginsFor = (withPlugin: boolean): readonly string[] => {
  if (withPlugin) {
    return ["plugins/sample"];
  }
  return [];
};

oracleProperty({
  id: "msch.repository-dependencies.allowances-and-plugins",
  owns: ["src/repository-dependencies/repository-dependencies.ts#dependencyRulesOf"],
  law: {
    statement:
      "dependencyRulesOf restricts devDependencies allowances to devDependencies, runtime allowances to dependencies/peerDependencies/optionalDependencies, and enforces exact versions on Claude Code plugins iff plugins are present.",
    authority: AUTHORITY,
    limits: "Evaluated over generated workspace names and plugin presence toggles.",
  },
  histories: {
    arbitrary: record({
      workspace: constantFrom(...WORKSPACES),
      withPlugin: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    devFields: ["devDependencies"],
    runtimeFields: RUNTIME_FIELDS,
    pluginExact: pluginsFor(plan.withPlugin),
  }),
  driver: (plan, observe) => {
    const allowance = { workspaces: [plan.workspace], dependencies: ["x"] };
    const rules = dependencyRulesOf({
      ...WORKSPACE,
      plugins: pluginsFor(plan.withPlugin),
      devDependencies: { devKey: allowance },
      dependencies: { runtimeKey: allowance },
    });
    const allowed = rules.allowed ?? {};
    const exact = rules.exactDependencies ?? {};
    const fieldsOf = (key: string): readonly string[] =>
      pipe(
        Rec.get(allowed, key),
        Option.map(({ fields }) => fields ?? []),
        Option.getOrElse((): readonly string[] => []),
      );
    observe("result", {
      devFields: fieldsOf("devKey"),
      runtimeFields: fieldsOf("runtimeKey"),
      pluginExact: exact[PLUGIN_DEPENDENCIES],
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "dependency rules field scoping and plugin exactness", expected),
});
