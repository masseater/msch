import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer } from "effect";
import { expect } from "vite-plus/test";

import { clippyRun } from "./clippy-run.ts";

/** @hime5 msch.test.clippy-run.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.clippy-run.manifest */
const MANIFEST = '[package]\nname = "app"\nversion = "0.0.0"\nedition = "2024"\n';

/** @hime5 msch.test.clippy-run.lockfile */
const LOCKFILE = 'version = 4\n\n[[package]]\nname = "app"\nversion = "0.0.0"\n';

const runWith = Effect.fn(function* runWith(manifest: string, source: string) {
  const root = yield* gitRepositoryWith({
    "Cargo.toml": manifest,
    "Cargo.lock": LOCKFILE,
    "src/lib.rs": source,
  });
  return yield* clippyRun(root);
});

/** @hime5 msch.test.clippy-run.passes */
const passesWithoutWarnings = Effect.gen(function* passesWithoutWarnings() {
  const result = yield* runWith(MANIFEST, "");

  expect(result).toStrictEqual({ passed: true, warnings: [] });
});

/** @hime5 msch.test.clippy-run.finds-cargo-warnings */
const findsTheWarningsOfCargo = Effect.gen(function* findsTheWarningsOfCargo() {
  const { passed, warnings } = yield* runWith(
    `${MANIFEST}\n[profile.dev.package.gone]\nopt-level = 1\n`,
    "",
  );

  expect(passed).toBe(true);
  expect(warnings).toContain(
    "warning: profile package spec `gone` in profile `dev` did not match any packages",
  );
});

/** @hime5 msch.test.clippy-run.fails-on-rustc-warnings */
const failsOnTheWarningsOfRustc = Effect.gen(function* failsOnTheWarningsOfRustc() {
  const { passed } = yield* runWith(MANIFEST, "fn unused() {}\n");

  expect(passed).toBe(false);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("msch task clippy", (it) => {
  it.effect("passes when nothing warns", () => passesWithoutWarnings, TIMEOUT);

  it.effect("finds the warnings that Cargo itself prints", () => findsTheWarningsOfCargo, TIMEOUT);

  it.effect("fails on a warning of rustc", () => failsOnTheWarningsOfRustc, TIMEOUT);
});
