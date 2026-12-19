import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { unwrittenIncludes } from "./cargo-config.ts";

/** @hime5 msch.test.cargo-config.pnpm-sources */
const PNPM_SOURCES = '[[include]]\npath = "../.pnpm/crates/config.toml"\noptional = true\n';

/** @hime5 msch.test.cargo-config.reports-unwritten */
const reportsUnwritten = Effect.gen(function* reportsUnwritten() {
  const root = yield* directoryWith({ ".cargo/config.toml": PNPM_SOURCES, "Cargo.toml": "" });

  const unwritten = yield* unwrittenIncludes(root);

  expect(unwritten).toStrictEqual(["../.pnpm/crates/config.toml"]);
});

/** @hime5 msch.test.cargo-config.passes-written */
const passesWritten = Effect.gen(function* passesWritten() {
  const root = yield* directoryWith({
    ".cargo/config.toml": `include = ["local.toml"]\n${PNPM_SOURCES}`,
    ".cargo/local.toml": "",
    ".pnpm/crates/config.toml": "",
  });

  const unwritten = yield* unwrittenIncludes(root);

  expect(unwritten).toStrictEqual([]);
});

/** @hime5 msch.test.cargo-config.reads-string-form */
const readsStringForm = Effect.gen(function* readsStringForm() {
  const root = yield* directoryWith({ ".cargo/config.toml": 'include = "missing.toml"\n' });

  const unwritten = yield* unwrittenIncludes(root);

  expect(unwritten).toStrictEqual(["missing.toml"]);
});

/** @hime5 msch.test.cargo-config.without-config */
const withoutConfig = Effect.gen(function* withoutConfig() {
  const root = yield* directoryWith({ "Cargo.toml": "" });

  const unwritten = yield* unwrittenIncludes(root);

  expect(unwritten).toStrictEqual([]);
});

layer(fixtureLayer)("unwritten cargo config includes", (it) => {
  it.effect("names an include whose file pnpm has not written yet", () => reportsUnwritten);

  it.effect("names nothing once every included file is written", () => passesWritten);

  it.effect("reads an include given as a single path", () => readsStringForm);

  it.effect("names nothing without a cargo config", () => withoutConfig);
});
