import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer } from "effect";
import { expect } from "vite-plus/test";

import { packageUnitsOf } from "./package-units.ts";

/** @hime5 msch.test.package-units.repository */
const REPOSITORY = {
  "pnpm-workspace.yaml": 'packages:\n  - "libs/*"\n',
  "package.json": '{ "name": "demo", "private": true }\n',
  "libs/open/package.json": '{ "name": "@demo/open", "version": "1.0.0" }\n',
  "libs/open/vite.config.ts": 'throw new Error("evaluated");\n',
  "libs/hidden/package.json": '{ "name": "@demo/hidden", "private": true }\n',
  "libs/hidden/vite.config.ts": "export default {};\n",
  "libs/plain/package.json": '{ "name": "@demo/plain", "version": "1.0.0" }\n',
  "libs/plain/src/index.ts": "export const plain = 1;\n",
};

/** @hime5 msch.test.package-units.units */
const UNITS = [
  { name: ".", paths: [] },
  { name: "libs/hidden", paths: [] },
  { name: "libs/open", paths: [] },
  { name: "libs/plain", paths: [] },
];

/** @hime5 msch.test.package-units.names-without-evaluating */
const namesPublicPackages = Effect.gen(function* namesPublicPackages() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const { treeShaking } = yield* packageUnitsOf(root, UNITS);

  expect(treeShaking).toStrictEqual([
    { directory: "libs/open", name: "@demo/open", unrelated: ["libs/hidden", "libs/plain"] },
  ]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the package units of a repository", (it) => {
  it.effect(
    "names the public packages with a config without running a config",
    () => namesPublicPackages,
  );
});
