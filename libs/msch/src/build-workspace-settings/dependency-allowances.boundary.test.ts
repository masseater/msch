import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { workspaceSettings } from "./run-workspace-settings.ts";

/** @hime5 msch.dependency-allowances.test.workspace */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

const settingsOf = Effect.fn("settingsOf")(function* settingsOf(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() => workspaceSettings({ root }));
});

/** @hime5 msch.dependency-allowances.test.root-config */
const ROOT_CONFIG = `export default {
  msch: { devDependencies: { "lapse exports test spans": { use: ["instrumentation"] } } },
};
`;

/** @hime5 msch.dependency-allowances.test.reads-root */
const readsRootAllowances = Effect.gen(function* readsRootAllowances() {
  const settings = yield* settingsOf({
    "package.json": `{ "name": "repository", "private": true }`,
    "vite.config.ts": ROOT_CONFIG,
    "apps/web/package.json": `{ "name": "web" }`,
  });

  expect(settings.devDependencies).toStrictEqual({
    ".: lapse exports test spans": {
      workspaces: ["."],
      dependencies: ["@opentelemetry/*", "dd-trace", "newrelic"],
    },
  });
});

layer(fixtureLayer)("dependency allowances", (it) => {
  it.effect(
    "reads the allowances of the root vite.config.ts as the workspace .",
    () => readsRootAllowances,
  );
});
