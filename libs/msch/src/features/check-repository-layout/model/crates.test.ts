import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer } from "effect";
import { expect } from "vite-plus/test";

import { checkCrates } from "./crates.ts";

/**
 * Checks that a Cargo workspace listing a missing member yields no findings instead of failing.
 * @hime5 msch.test.crates.survives-missing-member
 */
const survivesMissingMember = Effect.gen(function* survivesMissingMember() {
  const root = yield* gitRepositoryWith({
    "Cargo.toml": '[workspace]\nmembers = ["crates/gone"]\n',
    "package.json": "{}",
    "pnpm-workspace.yaml": "packages:\n  - crates/*\n",
  });
  const problems = yield* checkCrates(root);

  expect(problems).toStrictEqual([]);
});

/**
 * Checks that a crate installed under node_modules is left to the package that publishes it.
 * @hime5 msch.test.crates.skips-installed-crate
 */
const skipsInstalledCrate = Effect.gen(function* skipsInstalledCrate() {
  const root = yield* gitRepositoryWith({
    "Cargo.toml": '[workspace]\nmembers = ["apps/app/src-tauri"]\nresolver = "3"\n',
    "package.json": "{}",
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "vite.config.ts": "export default {};\n",
    "apps/app/package.json": '{ "name": "app", "private": true }',
    "apps/app/vite.config.ts":
      'export default { run: { tasks: { verify: { command: "true" } } } };\n',
    "apps/app/src-tauri/Cargo.toml":
      '[package]\nname = "app"\nversion = "0.0.0"\nedition = "2024"\n\n[dependencies]\nshell = { path = "../../../node_modules/.pnpm-config/shell" }\n',
    "apps/app/src-tauri/src/main.rs": "fn main() {}\n",
    "node_modules/.pnpm-config/shell/Cargo.toml":
      '[package]\nname = "shell"\nversion = "0.0.0"\nedition = "2024"\n',
    "node_modules/.pnpm-config/shell/src/lib.rs": "",
  });
  const problems = yield* checkCrates(root);

  expect(problems).toStrictEqual([]);
});

layer(Layer.mergeAll(nodeServicesLayer, fixtureLayer))("crates", (it) => {
  it.effect(
    "reports nothing instead of failing when cargo cannot read the workspace",
    () => survivesMissingMember,
  );

  it.effect(
    "leaves a crate installed under node_modules to the package that publishes it",
    () => skipsInstalledCrate,
  );
});
