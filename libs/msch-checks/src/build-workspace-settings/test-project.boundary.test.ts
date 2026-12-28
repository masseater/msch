import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { workspaceSettings } from "./run-workspace-settings.ts";

/** @hime5 msch.test.test-project.leaves-mod-tests-to-claude-code */
const leavesModTestsToClaudeCode = Effect.gen(function* leavesModTestsToClaudeCode() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
    "plugins/mod/package.json": `{ "name": "mod" }`,
    "plugins/mod/.claude-plugin/plugin.json": `{ "name": "mod" }`,
    "plugins/mod/hooks/hooks.json": `{ "modules": ["./register.tsx"] }`,
    "plugins/hook/package.json": `{ "name": "hook" }`,
    "plugins/hook/.claude-plugin/plugin.json": `{ "name": "hook" }`,
    "plugins/hook/hooks/hooks.json": `{ "hooks": {} }`,
  });
  const settings = yield* Effect.promise(() => workspaceSettings({ root }));

  expect(settings.testProjects).toStrictEqual([
    { extends: false, root: "plugins/hook", test: { name: "hook", isolate: false } },
    {
      extends: false,
      root: "plugins/mod",
      test: {
        name: "mod",
        isolate: false,
        exclude: ["**/node_modules/**", "**/.git/**", "hooks/**/*.test.{ts,tsx}"],
      },
    },
  ]);
});

/** @hime5 msch.test.test-project.reads-vitest-config */
const readsVitestConfig = Effect.gen(function* readsVitestConfig() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "apps/web/package.json": `{ "name": "web" }`,
    "apps/web/vite.config.ts": "export default {};\n",
    "apps/web/vitest.config.ts": "export default {};\n",
    "apps/worker/package.json": `{ "name": "worker" }`,
    "apps/worker/vitest.config.ts": "export default {};\n",
  });
  const settings = yield* Effect.promise(() => workspaceSettings({ root }));

  expect(
    pipe(
      settings.testProjects,
      Arr.map((project) => project.extends),
    ),
  ).toStrictEqual(["apps/web/vitest.config.ts", "apps/worker/vitest.config.ts"]);
});

layer(fixtureLayer)("test projects", (it) => {
  it.effect(
    "reads vitest.config.ts before vite.config.ts, as Vitest does",
    () => readsVitestConfig,
  );

  it.effect(
    "leaves the tests of a mod to claude plugin test, because they import claude-code/testing",
    () => leavesModTestsToClaudeCode,
  );
});
