import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRustTests } from "./rust-tests.ts";

/**
 * Minimal Cargo manifest of the fixture crate.
 * @hime5 msch.test.rust-tests.crate-manifest
 */
const CRATE = '[package]\nname = "kit"\n';

/**
 * Checks that a test binary under tests/ is reported as a separate test while one that replaces the
 * global allocator is left alone.
 * @hime5 msch.test.rust-tests.reports-separate-tests
 */
const reportsSeparateTests = Effect.gen(function* reportsSeparateTests() {
  const root = yield* gitRepositoryWith({
    "kit/Cargo.toml": CRATE,
    "kit/src/lib.rs": "mod parse;\n#[cfg(test)]\nmod tests { #[test]\nfn parses() {} }\n",
    "kit/src/parse.rs": "pub fn parse() {}\n",
    "kit/tests/parity.rs": "#[test]\nfn parity() {}\n",
    "kit/tests/no_alloc.rs":
      "#[global_allocator]\nstatic A: std::alloc::System = std::alloc::System;\n",
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkRustTests(root);
  const found = pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );

  expect(Arr.sort(found, Str.Order)).toStrictEqual(["colocated-test kit/tests/parity.rs"]);
});

layer(fixtureLayer)("rust tests", (it) => {
  it.effect(
    "reports separate test binaries that do not replace the global allocator",
    () => reportsSeparateTests,
  );
});
