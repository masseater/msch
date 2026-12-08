import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { settingsOf } from "./workspace-settings.test.support.ts";

/**
 * Root config that allows a dev dependency set for a stated reason.
 * @hime5 msch.dependency-allowances.test.root-config
 */
const ROOT_CONFIG = `export default {
  msch: { devDependencies: { "lapse exports test spans": { use: ["instrumentation"] } } },
};
`;

/**
 * Case where allowances declared at the root apply to the root workspace.
 * @hime5 msch.dependency-allowances.test.reads-root
 */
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
