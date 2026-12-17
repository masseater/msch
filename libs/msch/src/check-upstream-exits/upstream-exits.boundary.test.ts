import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkScatteredDeviations } from "./scattered-deviations.ts";
import { checkUpstreamExits } from "./upstream-exits.ts";

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const exits = yield* checkUpstreamExits(root);
  const scattered = yield* checkScatteredDeviations(root);
  return pipe(
    sortProblems([...exits, ...scattered]),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.upstream-exits.workspace-manifest */
const WORKSPACE = Arr.join(
  [
    "packages:",
    "  - apps/*",
    "# exit: unused",
    "overrides:",
    '  "langium>vscode-languageserver": "catalog:" # exit: npm:langium allows vscode-languageserver@>=11',
    "  zod@<4.6.6: ^4.6.6 # exit: unused",
    "  workerd: 1.20261115.1",
    "  capnp-es>typescript: '-' # exit: when capnp-es is fixed",
    "packageExtensions:",
    "  safer-buffer@2.1.2: # exit: unused",
    "    dependencies:",
    "      buffer: ^6.0.3",
    "patchedDependencies:",
    "  '@tanstack/intent@0.5.6': patches/intent.patch # exit: npm:@tanstack/intent@>0.5.6",
    "",
  ],
  "\n",
);

/** @hime5 msch.test.upstream-exits.cargo-manifest */
const CARGO = Arr.join(
  [
    "[workspace]",
    'members = ["crates/*"]',
    "[patch.crates-io]",
    'proc-macro-crate = { path = "patches/proc-macro-crate" } # exit: crate:tao requires gtk@>=0.19',
    'syn = { path = "patches/syn" }',
    "",
  ],
  "\n",
);

/** @hime5 msch.test.upstream-exits.flags-missing-and-invalid-exits */
const flagsMissingAndInvalidExits = Effect.gen(function* flagsMissingAndInvalidExits() {
  const findings = yield* findingsFor({ "pnpm-workspace.yaml": WORKSPACE, "Cargo.toml": CARGO });

  expect(findings).toStrictEqual([
    "Cargo.toml:5 upstream-exit",
    "pnpm-workspace.yaml:3 upstream-exit",
    "pnpm-workspace.yaml:7 upstream-exit",
    "pnpm-workspace.yaml:8 upstream-exit",
    "pnpm-workspace.yaml:10 upstream-exit",
  ]);
});

/** @hime5 msch.test.upstream-exits.flags-deviations-outside-the-root */
const flagsDeviationsOutsideTheRoot = Effect.gen(function* flagsDeviationsOutsideTheRoot() {
  const findings = yield* findingsFor({
    "package.json":
      '{\n  "name": "root",\n  "pnpm": {\n    "overrides": { "zod": "4.6.6" }\n  }\n}\n',
    "apps/web/package.json": '{\n  "name": "web",\n  "resolutions": { "zod": "4.6.6" }\n}\n',
    "apps/web/pnpm-workspace.yaml": "overrides:\n  zod: 4.6.6 # exit: unused\n",
    "crates/core/Cargo.toml":
      '[package]\nname = "core"\n\n[patch.crates-io]\nsyn = { path = "x" }\n',
    "libs/kit/package.json": '{ "name": "kit", "dependencies": { "zod": "4.6.6" } }\n',
  });

  expect(findings).toStrictEqual([
    "apps/web/package.json:3 upstream-deviation-place",
    "apps/web/pnpm-workspace.yaml:2 upstream-deviation-place",
    "crates/core/Cargo.toml:5 upstream-deviation-place",
    "package.json:4 upstream-deviation-place",
  ]);
});

/** @hime5 msch.test.upstream-exits.locked-workspace */
const LOCKED_WORKSPACE = Arr.join(
  [
    "packages:",
    "  - apps/*",
    "overrides:",
    "  '@scope/tool': 2.1.0 # exit: github:owner/repo#1 || npm:@scope/tool@>=2.0.0",
    "packageExtensions:",
    "  eslint-plugin-react-jsx@^5.30.1: # exit: npm:eslint-plugin-react-jsx@>5.30.8",
    "    dependencies:",
    "      entities: 9.0.0",
    "patchedDependencies:",
    "  fallow-type-aware@^3.56.0: patches/fallow-type-aware.patch # exit: npm:fallow-type-aware@>3.56.0",
    "  oxlint@1.97.0: patches/oxlint@1.97.0.patch # exit: npm:oxlint@>1.97.0",
    "  alchemy@2.0.0-pipeline-v2-test: patches/alchemy.patch # exit: npm:alchemy@>2.0.0-beta.87",
    "",
  ],
  "\n",
);

/** @hime5 msch.test.upstream-exits.pnpm-lock */
const PNPM_LOCK = Arr.join(
  [
    "lockfileVersion: '9.0'",
    "",
    "importers:",
    "  .: {}",
    "",
    "packages:",
    "  '@scope/tool@2.1.0':",
    "    resolution: {integrity: sha512-tool}",
    "  alchemy@2.0.0-pipeline-v2-test:",
    "    resolution: {integrity: sha512-alchemy}",
    "  eslint-plugin-react-jsx@5.30.9:",
    "    resolution: {integrity: sha512-jsx}",
    "  fallow-type-aware@3.57.0:",
    "    resolution: {integrity: sha512-fallow}",
    "  oxlint@1.97.0:",
    "    resolution: {integrity: sha512-oxlint}",
    "",
    "snapshots:",
    "  '@scope/tool@2.1.0': {}",
    "  alchemy@2.0.0-pipeline-v2-test: {}",
    "  eslint-plugin-react-jsx@5.30.9: {}",
    "  fallow-type-aware@3.57.0(tsrs@7.1.0-rc.3): {}",
    "  oxlint@1.97.0: {}",
    "",
  ],
  "\n",
);

/** @hime5 msch.test.upstream-exits.locked-cargo */
const LOCKED_CARGO = Arr.join(
  [
    "[workspace]",
    'members = ["crates/*"]',
    "[patch.crates-io]",
    'syn = { path = "patches/syn" } # exit: crate:syn@>2.0.99',
    'serde = { path = "patches/serde" } # exit: crate:serde@>1.0.200',
    "",
  ],
  "\n",
);

/** @hime5 msch.test.upstream-exits.cargo-lock */
const CARGO_LOCK = Arr.join(
  [
    "version = 4",
    "",
    "[[package]]",
    'name = "syn"',
    'version = "2.0.100"',
    'source = "registry+https://github.com/rust-lang/crates.io-index"',
    "",
    "[[package]]",
    'name = "serde"',
    'version = "1.0.200"',
    'source = "registry+https://github.com/rust-lang/crates.io-index"',
    "",
  ],
  "\n",
);

/** @hime5 msch.test.upstream-exits.flags-exits-met-by-lockfiles */
const flagsExitsMetByLockfiles = Effect.gen(function* flagsExitsMetByLockfiles() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": LOCKED_WORKSPACE,
    "pnpm-lock.yaml": PNPM_LOCK,
    "Cargo.toml": LOCKED_CARGO,
    "Cargo.lock": CARGO_LOCK,
  });

  expect(findings).toStrictEqual([
    "Cargo.toml:4 upstream-exit",
    "pnpm-workspace.yaml:4 upstream-exit",
    "pnpm-workspace.yaml:6 upstream-exit",
    "pnpm-workspace.yaml:10 upstream-exit",
  ]);
});

layer(fixtureLayer)("checkUpstreamExits", (it) => {
  it.effect(
    "flags deviations without a checkable exit condition",
    () => flagsMissingAndInvalidExits,
  );

  it.effect("flags deviations written outside the root files", () => flagsDeviationsOutsideTheRoot);

  it.effect(
    "flags published exit conditions already met by lockfiles",
    () => flagsExitsMetByLockfiles,
  );
});
