import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { cargoInputs, requestedFiles } from "./derive.ts";

/** @hime5 msch.test.derive-cargo.crate */
const CRATE = `[package]
name = "nested"
version = "0.0.0"
edition = "2024"

[workspace]
`;

/** @hime5 msch.test.derive-cargo.lock */
const LOCK = `version = 4

[[package]]
name = "nested"
version = "0.0.0"
`;

/** @hime5 msch.test.derive-cargo.tracks-every-read */
const nestedTracksEveryRead = Effect.gen(function* nestedTracksEveryRead() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages: []\n",
    "tools/nested/Cargo.lock": LOCK,
    "tools/nested/Cargo.toml": CRATE,
    "tools/nested/src/lib.rs": "",
  });
  const inputs = yield* Effect.promise(() =>
    cargoInputs({ directory: files.join(root, "tools/nested") }),
  );

  expect(inputs).toStrictEqual([
    { auto: true },
    { pattern: "!tools/nested/target/**", base: "workspace" },
  ]);
});

/** @hime5 msch.test.derive-cargo.finds-requested */
const findsRequested = Effect.gen(function* findsRequested() {
  const root = yield* gitRepositoryWith({
    ".gitignore": "dist\n",
    "crates/parser/dist/table.bin": "",
    "crates/parser/src/lib.rs": "",
    "crates/parser/tests/fixtures/deep/sample.ts": "",
    "crates/parser/tests/fixtures/view.tsx": "",
    "crates/parser/tests/run.ts": "",
  });
  const requested = yield* requestedFiles(root, [
    "crates/parser/dist/*.bin",
    "crates/parser/tests/fixtures/**",
    "!crates/parser/src/**",
  ]);

  expect(requested).toStrictEqual([
    "crates/parser/tests/fixtures/deep/sample.ts",
    "crates/parser/tests/fixtures/view.tsx",
    "crates/parser/dist/table.bin",
  ]);
});

layer(fixtureLayer)("the inputs of a cargo task", (it) => {
  it.effect(
    "are every file read outside its build output when the cargo workspace is not at the root of the pnpm workspace",
    () => nestedTracksEveryRead,
  );

  it.effect("know the files that the extras name, ignored ones too", () => findsRequested);
});
