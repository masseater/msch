import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { definePreset } from "@r_masseater/vpa-presets";
import { Effect } from "effect";
import type { UserConfig } from "vite-plus";
import { expect } from "vite-plus/test";

import { configIn } from "./define-config.ts";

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

const builtFor = Effect.fn(function* builtFor(given: UserConfig) {
  const root = yield* gitRepositoryWith(REPOSITORY);
  return yield* configIn(root, given);
});

type LintOverride = NonNullable<NonNullable<UserConfig["lint"]>["overrides"]>[number];

/** @hime5 msch.test.repository-config-skill.writers-only */
const WRITERS_ONLY: LintOverride = {
  files: ["libs/kit/src/**"],
  rules: { "msch-lint/db-writes-in-writers": "error" },
};

/** @hime5 msch.test.repository-config-skill.accepts-written-additions */
const acceptsWrittenAdditions = Effect.gen(function* acceptsWrittenAdditions() {
  const built = yield* builtFor({
    run: { tasks: { "db-check": "vp run -r db:check" } },
    gitHooks: { "pre-commit": ["GOMEMLIMIT=4GiB vp staged", "vp exec msch --staged"] },
    presets: {
      "local/writers-only": definePreset({
        reason: "only writers change the database",
        parts: { lint: { overrides: [WRITERS_ONLY] } },
      }),
    },
    test: { projects: [ACTIONS_PROJECT] },
  });

  const { gitHooks = {}, lint = {}, run = {}, test = {} } = built;

  expect(run.tasks).toHaveProperty("db-check");
  expect(lint.overrides).toContainEqual(expect.objectContaining(WRITERS_ONLY));
  expect(test.projects).toMatchObject([{ root: "libs/kit" }, ACTIONS_PROJECT]);
  expect(gitHooks["pre-commit"]).toContain("GOMEMLIMIT=4GiB vp staged");
});

layer(fixtureLayer)("skill task: set-up-msch-repository", (it) => {
  it.effect(
    "takes the changes that the skill writes in the object of defineConfig",
    () => acceptsWrittenAdditions,
    TIMEOUT,
  );
});
