import { layer } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { settingsOf } from "./workspace-settings.test.support.ts";

const ROOT_CONFIG = `export default {
  msch: { devDependencies: { "lapse exports test spans": { use: ["instrumentation"] } } },
};
`;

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
