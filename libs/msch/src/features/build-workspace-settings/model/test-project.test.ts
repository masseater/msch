import { layer } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { workspaceSettings } from "./workspace-settings.ts";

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
  const settings = yield* Effect.promise(() =>
    workspaceSettings({ root, ruleSets: {}, dependencySets: {} }),
  );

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

layer(fixtureLayer)("test projects", (it) => {
  it.effect(
    "leaves the tests of a mod to claude plugin test, because they import claude-code/testing",
    () => leavesModTestsToClaudeCode,
  );
});
