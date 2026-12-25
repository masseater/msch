import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";
import { expect } from "vite-plus/test";

import { lastBuilt } from "./built-config.ts";
import type { Expectations } from "./config-sections.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { configIn } from "./define-config.ts";
import { GIT_HOOKS } from "./git-hooks.ts";

/** @hime5 msch.test.repository-config-skill.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "acme", "private": true }\n',
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "libs/kit/package.json": '{ "name": "@acme/kit", "version": "0.0.0", "type": "module" }\n',
  "libs/kit/src/index.ts": "export const kit = 1;\n",
};

/** @hime5 msch.test.repository-config-skill.actions-project */
const ACTIONS_PROJECT = {
  test: { name: "actions", root: ".github/actions", include: ["*/*.test.ts"] },
};

/** @hime5 msch.test.repository-config-skill.timeout */
const TIMEOUT = 60_000;

const anchorsOf = (config: UserConfig): readonly string[] => {
  const expectations: Expectations = {
    enabledRules: new Set(),
    gitHooks: GIT_HOOKS,
    built: lastBuilt(),
    fallowRepeats: [],
  };
  return Arr.sort(
    pipe(
      weakeningsOf(expectations)(config),
      Arr.map(({ anchor }) => anchor),
    ),
    Str.Order,
  );
};

const builtFor = Effect.fn(function* builtFor(given: UserConfig) {
  const root = yield* gitRepositoryWith(REPOSITORY);
  return yield* Effect.promise(() => configIn(root, given));
});

/** @hime5 msch.test.repository-config-skill.accepts-written-additions */
const acceptsWrittenAdditions = Effect.gen(function* acceptsWrittenAdditions() {
  const built = yield* builtFor({
    run: { tasks: { "db-check": "vp run -r db:check" } },
    gitHooks: { "pre-commit": ["GOMEMLIMIT=4GiB vp staged", "vp exec msch --staged"] },
    lint: {
      overrides: [{ files: ["libs/kit/src/**"], rules: { "eslint/no-console": "error" } }],
    },
    test: { projects: [ACTIONS_PROJECT] },
  });

  expect(anchorsOf(built)).toStrictEqual([]);
});

/** @hime5 msch.test.repository-config-skill.flags-replaced-sections */
const flagsReplacedSections = Effect.gen(function* flagsReplacedSections() {
  const built = yield* builtFor({});
  const lint = built.lint ?? {};
  const config: UserConfig = {
    ...built,
    test: { projects: [ACTIONS_PROJECT] },
    lint: {
      ...lint,
      overrides: [
        ...(lint.overrides ?? []),
        { files: ["libs/kit/src/**"], rules: { "eslint/no-console": "off" } },
      ],
    },
  };

  expect(anchorsOf(config)).toStrictEqual([
    "eslint/no-console",
    "lint",
    "passWithNoTests",
    "sequencer",
    "test",
  ]);
});

/** @hime5 msch.test.repository-config-skill.flags-own-sequencer */
const flagsASequencerOfTheRepository = Effect.gen(function* flagsASequencerOfTheRepository() {
  const { BaseSequencer } = yield* Effect.promise(() => import("vite-plus/test/node"));
  const config = yield* builtFor({ test: { sequence: { sequencer: BaseSequencer } } });

  expect(anchorsOf(config)).toStrictEqual(["sequencer"]);
});

/** @hime5 msch.test.repository-config-skill.flags-dropped-hook-commands */
const flagsDroppedHookCommands = Effect.gen(function* flagsDroppedHookCommands() {
  const built = yield* builtFor({});
  const config: UserConfig = {
    ...built,
    gitHooks: { ...built.gitHooks, "pre-commit": ["vp staged"] },
  };

  expect(anchorsOf(config)).toStrictEqual(["gitHooks"]);
});

layer(fixtureLayer)("skill task: set-up-msch-repository", (it) => {
  it.effect(
    "accepts changes written in the object defineConfig takes",
    () => acceptsWrittenAdditions,
    TIMEOUT,
  );

  it.effect(
    "flags replaced test projects and a rule turned off in a lint override",
    () => flagsReplacedSections,
    TIMEOUT,
  );

  it.effect(
    "flags a test sequencer other than the one msch sets",
    () => flagsASequencerOfTheRepository,
    TIMEOUT,
  );

  it.effect(
    "flags a git hook changed after defineConfig without the commands msch puts there",
    () => flagsDroppedHookCommands,
    TIMEOUT,
  );
});
