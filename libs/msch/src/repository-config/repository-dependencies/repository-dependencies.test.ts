import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { Effect } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { PLUGIN_DEPENDENCIES, bannedWith, dependencyRulesOf } from "./repository-dependencies.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.test.repository-dependencies.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-dependencies.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.repository-dependencies.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.repository-dependencies.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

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

const pluginsFor = (withPlugin: boolean): readonly string[] => {
  if (withPlugin) {
    return ["plugins/sample"];
  }
  return [];
};

/** @hime5 msch.test.repository-dependencies.stack */
const STACK: Readonly<Record<string, readonly string[]>> = {
  "deploy with Alchemy": ["wrangler", "miniflare"],
  "draw with Effect UI": ["react"],
};

/** @hime5 msch.test.repository-dependencies.replaced-reasons */
const REPLACED_REASONS = {
  miniflare: "deploy with Alchemy。miniflare の代わりに other を使う",
  react: "draw with Effect UI。react の代わりに other を使う",
} as const;

oracleProperty({
  id: "msch.repository-dependencies.bans-and-plugins",
  owns: [
    "src/repository-config/repository-dependencies/repository-dependencies.ts#dependencyRulesOf",
    "src/repository-config/repository-dependencies/repository-dependencies.ts#bannedWith",
  ],
  law: {
    statement:
      "dependencyRulesOf enforces exact versions on Claude Code plugins iff plugins are present and hands out no allowance, and bannedWith keeps every banned package under its reason, adding the package to use instead to the reason of a package that has one.",
    authority: AUTHORITY,
    limits: "Evaluated over plugin presence and one package with a replacement.",
  },
  histories: {
    arbitrary: record({
      withPlugin: boolean(),
      replaced: constantFrom("miniflare" as const, "react" as const),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    allowed: false,
    pluginExact: pluginsFor(plan.withPlugin),
    banned: {
      ...pipe(
        STACK,
        Rec.map(Arr.filter((name) => name !== plan.replaced)),
        Rec.filter(Arr.isReadonlyArrayNonEmpty),
      ),
      [REPLACED_REASONS[plan.replaced]]: [plan.replaced],
    },
  }),
  driver: (plan, observe) => {
    const rules = dependencyRulesOf({ ...WORKSPACE, plugins: pluginsFor(plan.withPlugin) });
    const exact = rules.exactDependencies ?? {};
    observe("result", {
      allowed: "allowed" in rules,
      pluginExact: exact[PLUGIN_DEPENDENCIES],
      banned: bannedWith({ [plan.replaced]: "other" })(STACK),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "banned packages and plugin exactness", expected),
});
