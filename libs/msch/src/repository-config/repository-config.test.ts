import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { exempt } from "@r_masseater/msch-vocabulary";
import type { defineRule } from "@r_masseater/wism";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  Cause,
  Effect,
  Exit,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { boolean, constantFrom, record } from "fast-check";
import type { UserConfig } from "vite-plus";

import type { CargoInputs } from "#/repository-tasks/index.ts";
import { SECRETS, TEXTLINT } from "#/repository-text/index.ts";

import { assembledFrom } from "./repository-config.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

const configOf = (options: Parameters<typeof assembledFrom>[0]): UserConfig =>
  assembledFrom(options).config;

type DerivedOptions = Parameters<typeof assembledFrom>[0];
type Rule = Parameters<typeof defineRule>[0];

/** @hime5 msch.test.repository-config.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-config.one */
const ONE = 1;

/** @hime5 msch.test.repository-config.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.repository-config.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-config.proper-nouns */
const PROPER_NOUNS: readonly string[] = ["個人情報保護法", "超かぐや姫!"];

/** @hime5 msch.test.repository-config.base-workspace */
const WORKSPACE: WorkspaceSettings = {
  lint: {
    overrides: [],
    oracles: [],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: ["apps/web/src/app/worker.ts"],
    siteEntries: ["apps/docs/src/app/entry.server.ts"],
    launchedEntries: [],
    alchemyRuntimeClasses: ["apps/web/src/cache.worker.ts"],
    mods: ["plugins/a/hooks/**/*.{ts,tsx}"],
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

const builtWith = (
  options: Omit<
    DerivedOptions,
    "workspace" | "cargo" | "units" | "compat" | "treeShaking" | "workflows" | "manifests"
  >,
  nativeTasks: readonly string[],
): UserConfig =>
  configOf({
    ...options,
    workspace: { ...WORKSPACE, tasks: { ...WORKSPACE.tasks, native: nativeTasks } },
    cargo: Option.none<CargoInputs>(),
    units: [{ name: ".", paths: ["README.md"] }],
    compat: { workspaces: [], inCi: false },
    treeShaking: [],
    workflows: true,
    manifests: Option.none(),
  });

const reportedByPlacement = (config: UserConfig, files: readonly string[]): readonly string[] => {
  const settings = pipe(
    Option.fromNullishOr(config.wism),
    Option.flatMap((wism) => Option.fromNullishOr(wism.settings)),
    Option.getOrElse(() => ({})),
  );
  const rule = pipe(
    Option.fromNullishOr(config.wism),
    Option.flatMap(({ plugins }) => Option.fromNullishOr(plugins)),
    Option.flatMap(Rec.get("structure")),
    Option.filter((plugin) => "rules" in plugin),
    Option.flatMap(({ rules }) => Rec.get(rules, "placement")),
  );
  const runRule = ({ check }: Rule): readonly string[] => {
    const found: string[] = [];
    const checked = check({
      root: "/repo",
      files,
      edges: [],
      modules: {},
      options: {},
      settings,
      report: ({ path }) => {
        found.push(path);
      },
    });
    if (!Effect.isEffect(checked)) {
      return found;
    }
    return checked.pipe(
      Effect.runSyncExit,
      Exit.match({
        onFailure: (cause) => [Cause.pretty(cause)],
        onSuccess: (): readonly string[] => found,
      }),
    );
  };
  return pipe(
    rule,
    Option.map(runRule),
    Option.getOrElse((): readonly string[] => []),
  );
};

const filesWithout = (config: UserConfig, rule: string): readonly string[] =>
  pipe(
    Option.fromNullishOr(config.lint),
    Option.flatMap(({ overrides }) => Option.fromNullishOr(overrides)),
    Option.toArray,
    Arr.flatten,
    Arr.filter(({ rules }) =>
      pipe(
        Option.fromNullishOr(rules),
        Option.exists((ruleMap) => ruleMap[rule] === "off"),
      ),
    ),
    Arr.flatMap(({ files }) => files),
  );

const hasRemoteCacheUrl = (config: UserConfig, url: string): boolean =>
  pipe(
    Option.fromNullishOr(config.run),
    Option.flatMap(({ cache }) => Option.fromNullishOr(cache)),
    Option.filter(Predicate.isObject),
    Option.flatMap((cache) => Option.fromNullishOr(cache["remote"])),
    Option.filter(Predicate.isObject),
    Option.exists((remote) => remote["url"] === url),
  );

const dailyHasDep = (config: UserConfig, dep: string): boolean =>
  pipe(
    Option.fromNullishOr(config.run),
    Option.flatMap(({ tasks }) => Option.fromNullishOr(tasks)),
    Option.flatMap(Rec.get("daily")),
    Option.filter(Predicate.isObject),
    Option.exists((daily) => {
      const deps = daily["dependsOn"];
      return Arr.isArray(deps) && Arr.contains(pipe(deps, Arr.filter(Predicate.isString)), dep);
    }),
  );

const allowlistOf = (config: UserConfig): readonly unknown[] =>
  pipe(
    Option.fromNullishOr(config.textlint),
    Option.flatMap(({ filters }) => Option.fromNullishOr(filters)),
    Option.flatMap(Rec.get("allowlist")),
    Option.filter(Predicate.isObject),
    Option.flatMap((allowlist) => {
      const { allow } = allowlist;
      if (Arr.isArray(allow)) {
        return Option.some(allow);
      }
      return Option.none();
    }),
    Option.getOrElse((): readonly unknown[] => []),
  );

const writtenValuesWin = (config: UserConfig): boolean => {
  const presetWritten = pipe(
    Option.fromNullishOr(config.textlint),
    Option.flatMap(({ rules }) => Option.fromNullishOr(rules)),
    Option.exists(
      (rules) =>
        Predicate.isObject(rules["@r_masseater/preset-ja"]) &&
        rules["@textlint-ja/preset-ai-writing"] === true,
    ),
  );
  const checkWritten = pipe(
    Option.fromNullishOr(config.run),
    Option.flatMap(({ tasks }) => Option.fromNullishOr(tasks)),
    Option.flatMap(Rec.get("check")),
    Option.exists((task) => task === "true"),
  );
  return presetWritten && checkWritten;
};

const ignoresOf = (
  section: { readonly ignorePatterns?: readonly string[] } | undefined,
): readonly string[] =>
  pipe(
    Option.fromNullishOr(section),
    Option.flatMap(({ ignorePatterns }) => Option.fromNullishOr(ignorePatterns)),
    Option.getOrElse((): readonly string[] => []),
  );

const textIgnoresOf = (config: UserConfig): readonly string[] =>
  pipe(
    Option.fromNullishOr(config.textlint),
    Option.flatMap(({ ignores }) => Option.fromNullishOr(ignores)),
    Option.getOrElse((): readonly string[] => []),
  );

const exemptionsAlignedFor = (config: UserConfig): boolean =>
  Arr.join(ignoresOf(config.lint), ",") === Arr.join(exempt, ",") &&
  Arr.join(ignoresOf(config.fmt), ",") === Arr.join(exempt, ",") &&
  Arr.join(textIgnoresOf(config), ",") === Arr.join(TEXTLINT.ignores ?? [], ",");

const h56mMatches = (config: UserConfig): boolean =>
  pipe(
    Option.fromNullishOr(config.h56m),
    Option.flatMap(({ filter }) => Option.fromNullishOr(filter)),
    Option.exists((filter) => Str.includes("fixtures")(filter) && filter === SECRETS.filter),
  );

const testProjectsOf = (config: UserConfig): readonly unknown[] =>
  pipe(
    Option.fromNullishOr(config.test),
    Option.flatMap(({ projects }) => Option.fromNullishOr(projects)),
    Option.getOrElse((): readonly unknown[] => []),
  );

const buildConfigForPlan = (plan: {
  readonly withRemoteCache: boolean;
  readonly withNative: boolean;
  readonly properNoun: string;
}): UserConfig => {
  const nativeTasks: string[] = [];
  if (plan.withNative) {
    nativeTasks.push("@r_masseater/y8#native");
  }
  const baseRun = { tasks: { check: "true", "db-check-all": "vp run -r db:check" } };
  let runSection: UserConfig["run"] = baseRun;
  if (plan.withRemoteCache) {
    runSection = {
      ...baseRun,
      cache: { remote: { url: "https://cache.example/projects/demo" } },
    };
  }
  return builtWith(
    {
      given: {
        textlint: {
          filters: { allowlist: { allow: [plan.properNoun] } },
          rules: { "@r_masseater/preset-ja": { "no-taigendome": false } },
        },
        run: runSection,
        test: { projects: [{ test: { name: "actions", sequence: { groupOrder: 9 } } }] },
      },
    },
    nativeTasks,
  );
};

oracleProperty({
  id: "msch.repository-config.assembly-invariants",
  owns: ["src/repository-config/index.ts#assembledFrom"],
  law: {
    statement:
      "assembledFrom configures local/remote task cache, wires verify/ci/daily task dependencies, enforces wism placement on member workspaces, preserves msch exemptions/h56m/default-export entries/proper nouns, turns get-or-insert off in the modules of Claude Code plugins, whose types lack getOrInsertComputed, lets a written task or textlint rule win over the built one while the other built rules stay, and runs each test project, the repository's own after the workspaces, in a Vitest group of its own.",
    authority: AUTHORITY,
    limits: "Evaluated over remoteCache, native task, and proper noun toggles.",
  },
  histories: {
    arbitrary: record({
      withRemoteCache: boolean(),
      withNative: boolean(),
      properNoun: constantFrom(...PROPER_NOUNS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    remoteCacheSet: plan.withRemoteCache,
    dailyDependsOnNative: plan.withNative,
    placementReportsMemberStrayOnly: true,
    properNounAllowed: true,
    exemptionsAligned: true,
    h56mMatchesSecrets: true,
    defaultExportsAllowed: true,
    modsKeepOlderBuiltins: ["plugins/a/hooks/**/*.{ts,tsx}"],
    writtenValuesWin: true,
    testProjects: [
      { root: "apps/web", test: { name: "apps/web", sequence: { groupOrder: 0 } } },
      { test: { name: "actions", sequence: { groupOrder: 1 } } },
    ],
  }),
  driver: (plan, observe) => {
    const config = buildConfigForPlan(plan);
    const allowedDefaults = filesWithout(config, "import/no-default-export");
    const placement = reportedByPlacement(config, [
      "apps/web/package.json",
      "apps/web/stray.ts",
      "libs/kit/package.json",
      "tools/x/package.json",
      "tools/x/stray.ts",
    ]);
    observe("result", {
      remoteCacheSet: hasRemoteCacheUrl(config, "https://cache.example/projects/demo"),
      dailyDependsOnNative: dailyHasDep(config, "@r_masseater/y8#native"),
      placementReportsMemberStrayOnly:
        placement.length === ONE && Arr.contains(placement, "apps/web/stray.ts"),
      properNounAllowed: Arr.contains(allowlistOf(config), plan.properNoun),
      exemptionsAligned: exemptionsAlignedFor(config),
      h56mMatchesSecrets: h56mMatches(config),
      defaultExportsAllowed:
        Arr.contains(allowedDefaults, "libs/kit/src/index.ts") &&
        Arr.contains(allowedDefaults, "apps/web/src/app/worker.ts") &&
        Arr.contains(allowedDefaults, "apps/docs/src/app/entry.server.ts") &&
        Arr.contains(allowedDefaults, "apps/web/src/cache.worker.ts"),
      modsKeepOlderBuiltins: filesWithout(config, "msch-lint/get-or-insert"),
      writtenValuesWin: writtenValuesWin(config),
      testProjects: testProjectsOf(config),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "defineConfig assembly invariants", expected),
});
