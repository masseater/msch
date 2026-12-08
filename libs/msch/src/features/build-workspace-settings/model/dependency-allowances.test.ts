import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { settingsOf } from "./workspace-settings.test.support.ts";

/** @hime5 msch.dependency-allowances.test.root-config Root config that allows a dev dependency set for a stated reason. */
const ROOT_CONFIG = `export default {
  msch: { devDependencies: { "lapse exports test spans": { use: ["instrumentation"] } } },
};
`;

/** @hime5 msch.dependency-allowances.test.reads-root Case where allowances declared at the root apply to the root workspace. */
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
