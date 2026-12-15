import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";
import { expect } from "vite-plus/test";

import { lastBuilt } from "./built-config.ts";
import type { Expectations } from "./config-sections.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { repositoryConfig } from "./config.ts";
import type { RepositoryOptions } from "./config.ts";
import { GIT_HOOKS } from "./repository-tasks.ts";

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

const builtFor = Effect.fn("builtFor")(function* builtFor(
  options: Omit<RepositoryOptions, "root">,
) {
  const root = yield* gitRepositoryWith(REPOSITORY);
  return yield* Effect.promise(() => repositoryConfig({ root, ...options }));
});

type TestProjects = NonNullable<NonNullable<UserConfig["test"]>["projects"]>;

const projectsOf = (built: UserConfig): TestProjects =>
  pipe(
    Option.fromNullishOr(built.test),
    Option.flatMap((test) => Option.fromNullishOr(test.projects)),
    Option.getOrElse((): TestProjects => []),
  );

/** @hime5 msch.test.repository-config-skill.accepts-options-and-additions */
const acceptsOptionsAndAdditions = Effect.gen(function* acceptsOptionsAndAdditions() {
  const built = yield* builtFor({
    run: { tasks: { "db-check": "vp run -r db:check" } },
    gitHooks: { "pre-commit": ["GOMEMLIMIT=4GiB vp staged", "vp exec msch --staged"] },
    overrides: [{ files: ["libs/kit/src/**"], rules: { "eslint/no-console": "error" } }],
  });
  const config: UserConfig = {
    ...built,
    test: { ...built.test, projects: [...projectsOf(built), ACTIONS_PROJECT] },
  };

  expect(anchorsOf(config)).toStrictEqual([]);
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

  expect(anchorsOf(config)).toStrictEqual(["eslint/no-console", "lint", "passWithNoTests", "test"]);
});

/** @hime5 msch.test.repository-config-skill.flags-dropped-hook-commands */
const flagsDroppedHookCommands = Effect.gen(function* flagsDroppedHookCommands() {
  const built = yield* builtFor({ gitHooks: { "pre-commit": ["vp staged"] } });

  expect(anchorsOf(built)).toStrictEqual(["gitHooks"]);
});

layer(fixtureLayer)("skill task: set-up-msch-repository", (it) => {
  it.effect(
    "accepts changes passed through the options and test projects added after the built ones",
    () => acceptsOptionsAndAdditions,
    TIMEOUT,
  );

  it.effect(
    "flags replaced test projects and a rule turned off in a lint override",
    () => flagsReplacedSections,
    TIMEOUT,
  );

  it.effect(
    "flags a git hook passed without the commands msch puts there",
    () => flagsDroppedHookCommands,
    TIMEOUT,
  );
});
