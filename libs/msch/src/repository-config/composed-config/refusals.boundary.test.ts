import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, Option, Predicate } from "effect";
import type { UserConfig } from "vite-plus";
import { expect } from "vite-plus/test";

import { composedConfig } from "./composed-config.ts";
import type { RepositoryFacts } from "./repository-presets/index.ts";

/** @hime5 msch.test.refusals.facts */
const FACTS: RepositoryFacts = {
  workspace: Option.some({
    lint: {
      oracles: [],
      publicEntries: ["libs/kit/src/index.ts"],
      deployEntries: [],
      siteEntries: [],
      launchedEntries: [],
      alchemyRuntimeClasses: [],
      mods: [],
    },
    members: ["apps/web", "libs/kit"],
    plugins: [],
    packagedPlugins: [],
    crates: [],
    ignoredDirectories: [],
    testProjects: [{ root: "apps/web", test: { name: "apps/web" } }],
    tasks: { verify: [], test: [], native: [] },
    ploverPlugin: Option.none(),
    indexSkill: Option.none(),
    files: ["libs/kit/src/index.ts"],
    fallow: [],
  }),
  peers: Option.some({}),
  usesCargo: true,
  run: Option.some({
    cache: { scripts: true, tasks: true },
    tasks: {
      lint: { command: "vp lint", cache: { input: ["src/**"], output: [] } },
      test: { command: "vp test run", cache: { input: ["src/**"], output: [] } },
      verify: { command: [], dependsOn: ["lint"] },
    },
  }),
};

const builtWith = (given: UserConfig): ReturnType<typeof composedConfig> =>
  composedConfig({ ...FACTS, given, keys: Option.none() });

const messageOf = (failure: unknown): string => {
  if (Predicate.hasProperty(failure, "message") && Predicate.isString(failure.message)) {
    return failure.message;
  }
  return String(failure);
};

type Parts = Exclude<
  NonNullable<Parameters<typeof definePreset>[0]["parts"]>,
  (...parameters: never) => unknown
>;

type Rules = NonNullable<NonNullable<UserConfig["lint"]>["rules"]>;

const own = (parts: Parts): UserConfig => ({
  presets: { "local/own": definePreset({ reason: "this repository decides it", parts }) },
});

const overriding = (rules: Rules): UserConfig =>
  own({ lint: { overrides: [{ files: ["**/*.ts"], rules }] } });

/** @hime5 msch.test.refusals.refused */
const REFUSED: readonly (readonly [string, UserConfig, string])[] = [
  ["a category turned off", { lint: { categories: { pedantic: "off" } } }, "pedantic"],
  ["a rule turned off", { lint: { rules: { "eslint/no-console": "off" } } }, "no-console"],
  [
    "a rule lowered to a warning",
    { lint: { rules: { "eslint/no-console": "warn" } } },
    "no-console",
  ],
  [
    "a rule turned off for some files by a preset",
    overriding({ "eslint/no-console": "off" }),
    "no-console",
  ],
  [
    "a rule that only its category turns on turned off by a preset",
    overriding({ "import/no-mutable-exports": "off" }),
    "no-mutable-exports",
  ],
  [
    "the options of a rule that only its category turns on",
    overriding({ "eslint/max-depth": ["error", { max: 100 }] }),
    "eslint/max-depth",
  ],
  [
    "the options of a rule named without its plugin",
    overriding({ "max-depth": ["error", { max: 100 }] }),
    "max-depth",
  ],
  [
    "the options of a rule named by an alias of its plugin",
    overriding({ "@typescript-eslint/array-type": ["error", { default: "generic" }] }),
    "array-type",
  ],
  [
    "other options of a rule that a preset of msch turns on",
    own({
      lint: {
        overrides: [
          {
            files: ["**/bin/**"],
            rules: { "msch-lint/wiring-only-commands": ["error", { max: 9 }] },
          },
        ],
      },
    }),
    "wiring-only-commands",
  ],
  [
    "a rule that msch leaves off on purpose turned on",
    overriding({ "effecttsgo/missing-pipeable-signature": "error" }),
    "missing-pipeable-signature",
  ],
  [
    "an exception",
    {
      presets: {
        "local/own": definePreset({
          reason: "this repository decides it",
          except: {
            "short-code": {
              lint: { overrides: [{ files: ["**"], rules: { "eslint/max-lines": "off" } }] },
            },
          },
        }),
      },
    },
    "except",
  ],
  ["files that fallow does not read", { fallow: { ignorePatterns: ["old/**"] } }, "ignorePatterns"],
  ["an entry of fallow", { fallow: { entry: ["src/worker.ts"] } }, "fallow.entry"],
  [
    "a dependency that fallow does not count, in a preset",
    own({ fallow: { ignoreDependencies: ["left-pad"] } }),
    "fallow.ignoreDependencies",
  ],
  [
    "a rule of fallow turned off",
    { fallow: { rules: { "unused-export": "off" } } },
    "unused-export",
  ],
  [
    "a rule of fallow that msch leaves off turned on",
    own({ fallow: { rules: { "private-type-leak": "error" } } }),
    "private-type-leak",
  ],
  [
    "a banned package",
    { treelint: { rules: { "dependencies/banned": "off" } } },
    "dependencies/banned",
  ],
  [
    "a package.json that the dependency rules do not read",
    { treelint: { ignores: ["libs/**"] } },
    "libs/**",
  ],
  [
    "tests in verify",
    { run: { tasks: { verify: { command: [], dependsOn: ["test"] } } } },
    "verify",
  ],
  ["a task without a cache", { run: { cache: false } }, "cache"],
  ["another command of a built task", { run: { tasks: { lint: { command: "true" } } } }, "lint"],
  ["another base of the commit rules", { commitlint: { extends: [] } }, "commitlint"],
  ["a run without tests that fails", { test: { passWithNoTests: false } }, "passWithNoTests"],
  [
    "a skill of msch again",
    {
      skills: {
        "Effect-TS/skills": {
          commit: "155c50c911f9c99c294ef8a4461981c5bbe6453e",
          root: "skills",
          skills: ["effect-ts"],
        },
      },
    },
    "Effect-TS/skills",
  ],
  [
    "another commit of a skill of msch",
    {
      skills: {
        "Effect-TS/skills": {
          commit: "0000000000000000000000000000000000000001",
          root: "skills",
          skills: ["effect-ts"],
        },
      },
    },
    "commit",
  ],
  [
    "another version of a tool of msch",
    { dependencies: { "nextest-rs/nextest": { version: "0.9.1" } } },
    "version",
  ],
];

const refuses = Effect.fn(function* refuses([, given, named]: (typeof REFUSED)[number]) {
  const failure = yield* Effect.flip(builtWith(given));

  expect(messageOf(failure)).toContain(named);
});

/** @hime5 msch.test.refusals.accepted */
const ACCEPTED: readonly (readonly [string, UserConfig])[] = [
  ["nothing of its own", {}],
  [
    "a rule of msch turned on for more files",
    overriding({ "msch-lint/db-writes-in-writers": "error" }),
  ],
  ["a task of its own", { run: { tasks: { "db-check-all": "vp run -r db:check" } } }],
  ["a test project of its own", { test: { projects: [{ test: { name: "actions" } }] } }],
  ["a hook that runs more than verify", { gitHooks: { "pre-push": ["vp exec msch verify ci"] } }],
  ["files that only the lint leaves out", { lint: { ignorePatterns: ["old/**"] } }],
  [
    "files and rules that a linter leaves out with its own settings",
    { y8: { ignores: ["old/**"], rules: { "markdownlint/MD041": "off" } } },
  ],
  ["proper nouns", own({ textlint: { filters: { allowlist: { allow: ["超かぐや姫!"] } } } })],
];

const accepts = Effect.fn(function* accepts([, given]: (typeof ACCEPTED)[number]) {
  const config = yield* builtWith(given);

  expect(config).toMatchObject({
    lint: { categories: { correctness: "error", pedantic: "error" } },
  });
});

layer(nodeServicesLayer)("what a repository may write", (it) => {
  it.effect.each(REFUSED)("refuses %s", refuses);

  it.effect.each(ACCEPTED)("accepts %s", accepts);
});
