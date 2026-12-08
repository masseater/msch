import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkUnneededFiles } from "./unneeded-files.ts";

/**
 * Rust toolchain installer command that fixtures write into workflows and scripts.
 * @hime5 msch.test.unneeded-files.installer
 */
const INSTALLER = "rustup";

/**
 * Cargo command used in fixtures to fetch or install crates by hand.
 * @hime5 msch.test.unneeded-files.fetcher
 */
const FETCHER = "cargo";

/**
 * GitHub Action reference that installs Rust in a fixture workflow.
 * @hime5 msch.test.unneeded-files.setup-action
 */
const SETUP_ACTION = "dtolnay/rust-toolchain@stable";

/**
 * Workspace manifest that lets pnpm manage Cargo crates.
 * @hime5 msch.test.unneeded-files.pnpm-cargo
 */
const PNPM_CARGO = "packages:\n  - tools/*\ncargo:\n  enabled: true\n";

/**
 * Workspace manifest that lists packages but leaves Cargo outside pnpm.
 * @hime5 msch.test.unneeded-files.pnpm-only
 */
const PNPM_ONLY = "packages:\n  - tools/*\n";

/**
 * Root Cargo.toml declaring a Cargo workspace with one member crate.
 * @hime5 msch.test.unneeded-files.root-manifest
 */
const ROOT_MANIFEST = '[workspace]\nmembers = ["tools/mosaic"]\n';

/**
 * Lines pnpm writes into .cargo/config.toml to include its managed crate sources.
 * @hime5 msch.test.unneeded-files.pnpm-block
 */
const PNPM_BLOCK = [
  "# >>> pnpm-managed cargo sources >>>",
  "[[include]]",
  'path = "../.pnpm/crates/config.toml"',
  "optional = true",
  "# <<< pnpm-managed cargo sources <<<",
  "",
];

/**
 * Cargo.toml of a member crate inside the workspace.
 * @hime5 msch.test.unneeded-files.member-manifest
 */
const MEMBER_MANIFEST = '[package]\nname = "mosaic"\n';

/**
 * Cargo.toml of a crate that is its own nested Cargo workspace.
 * @hime5 msch.test.unneeded-files.tools-manifest
 */
const TOOLS_MANIFEST = '[package]\nname = "cargo-tools"\n\n[workspace]\n';

/**
 * Builds a git repository from the given files, runs the unneeded-files check on it and lists each
 * finding as path, line and rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkUnneededFiles(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that npm, yarn and bun lockfiles, member Cargo.lock files, .cargo/config, a pnpm-only
 * .cargo/config.toml and .pnpm are reported while a nested workspace keeps its lockfile.
 * @hime5 msch.test.unneeded-files.flags-files-pnpm-replaces
 */
const flagsFilesPnpmReplaces = Effect.gen(function* flagsFilesPnpmReplaces() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": PNPM_CARGO,
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    "package-lock.json": "{}\n",
    "tools/site/yarn.lock": "\n",
    "tools/site/bun.lock": "{}\n",
    "Cargo.toml": ROOT_MANIFEST,
    "Cargo.lock": "version = 4\n",
    "tools/mosaic/Cargo.toml": MEMBER_MANIFEST,
    "tools/mosaic/Cargo.lock": "version = 4\n",
    "tools/cargo-tools/Cargo.toml": TOOLS_MANIFEST,
    "tools/cargo-tools/Cargo.lock": "version = 4\n",
    ".cargo/config": "[build]\n",
    ".cargo/config.toml": Arr.join(PNPM_BLOCK, "\n"),
    "tools/mosaic/.cargo/config.toml": Arr.join(["[build]", "jobs = 2", ...PNPM_BLOCK], "\n"),
    ".pnpm/crates/config.toml": "\n",
    ".pnpm/crates/crates-io/serde/Cargo.toml": "\n",
  });

  expect(findings).toStrictEqual([
    ".cargo/config:1 unneeded-file",
    ".cargo/config.toml:1 unneeded-file",
    ".pnpm/crates/config.toml:1 unneeded-file",
    "package-lock.json:1 unneeded-file",
    "tools/mosaic/Cargo.lock:1 unneeded-file",
    "tools/site/bun.lock:1 unneeded-file",
    "tools/site/yarn.lock:1 unneeded-file",
  ]);
});

/**
 * Checks that the bun.lock Claude Code installs a plugin from survives while other plugin lockfiles
 * are reported.
 * @hime5 msch.test.unneeded-files.keeps-lockfiles-of-plugins
 */
const keepsLockfilesOfPlugins = Effect.gen(function* keepsLockfilesOfPlugins() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": PNPM_ONLY,
    "plugins/mod/.claude-plugin/plugin.json": "{}\n",
    "plugins/mod/bun.lock": "{}\n",
    "plugins/mod/package-lock.json": "{}\n",
    "plugins/other/bun.lock": "{}\n",
  });

  expect(findings).toStrictEqual([
    "plugins/mod/package-lock.json:1 unneeded-file",
    "plugins/other/bun.lock:1 unneeded-file",
  ]);
});

/**
 * Checks that toolchain installs, crate fetches, cargo installs and mise Rust tools are reported
 * once pnpm manages Cargo.
 * @hime5 msch.test.unneeded-files.flags-toolchain-setup
 */
const flagsToolchainSetup = Effect.gen(function* flagsToolchainSetup() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": PNPM_CARGO,
    "Cargo.toml": ROOT_MANIFEST,
    ".github/workflows/verify.yml": pipe(
      [
        "jobs:",
        "  build:",
        "    steps:",
        `      - uses: ${SETUP_ACTION}`,
        `      - run: ${INSTALLER} toolchain install`,
        `      - run: ${INSTALLER} target add x86_64-apple-darwin`,
        `      - run: ${FETCHER} fetch --locked`,
        `      - run: ${FETCHER} install --locked clap-validator`,
        `      - run: ${FETCHER} binstall gungraun-runner`,
        "",
      ],
      Arr.join("\n"),
    ),
    ".claude/hooks/session-start.sh": `${INSTALLER} toolchain install >&2\n`,
    "mise.toml": '[tools]\nnode = "26"\nrust = "1.100"\n"cargo:fallow-cli" = "1"\n',
  });

  expect(findings).toStrictEqual([
    ".claude/hooks/session-start.sh:1 unneeded-setup",
    ".github/workflows/verify.yml:4 unneeded-setup",
    ".github/workflows/verify.yml:5 unneeded-setup",
    ".github/workflows/verify.yml:6 unneeded-setup",
    ".github/workflows/verify.yml:7 unneeded-setup",
    ".github/workflows/verify.yml:8 unneeded-setup",
    ".github/workflows/verify.yml:9 unneeded-setup",
    "mise.toml:3 unneeded-setup",
  ]);
});

/**
 * Checks that a root Cargo workspace is reported when pnpm does not enable Cargo.
 * @hime5 msch.test.unneeded-files.flags-crates-outside-pnpm
 */
const flagsCratesOutsidePnpm = Effect.gen(function* flagsCratesOutsidePnpm() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": PNPM_ONLY,
    "Cargo.toml": ROOT_MANIFEST,
    "tools/mosaic/Cargo.toml": MEMBER_MANIFEST,
    "tools/mosaic/Cargo.lock": "version = 4\n",
    ".github/workflows/verify.yml": `      - run: ${INSTALLER} toolchain install\n`,
  });

  expect(findings).toStrictEqual(["Cargo.toml:1 cargo-outside-pnpm"]);
});

/**
 * Checks that a Cargo workspace below the root keeps its Cargo.lock and that its .pnpm crate config
 * is reported once.
 * @hime5 msch.test.unneeded-files.keeps-lockfiles-of-nested-workspaces
 */
const keepsLockfilesOfNestedWorkspaces = Effect.gen(function* keepsLockfilesOfNestedWorkspaces() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": PNPM_CARGO,
    "libs/env/package.json": "{}\n",
    "libs/env/daemon/Cargo.toml": MEMBER_MANIFEST,
    "libs/env/daemon/Cargo.lock": "version = 4\n",
    "libs/env/daemon/.pnpm/crates/config.toml": "\n",
    "libs/env/daemon/.pnpm/rust/bin/cargo": "\n",
    "tools/notes/Cargo.lock": "version = 4\n",
  });

  expect(findings).toStrictEqual([
    "libs/env/daemon/.pnpm/crates/config.toml:1 unneeded-file",
    "tools/notes/Cargo.lock:1 unneeded-file",
  ]);
});

/**
 * Checks that repositories lacking a pnpm workspace or lacking crates get no finding, even with
 * other lockfiles or toolchain commands.
 * @hime5 msch.test.unneeded-files.passes-repositories-without-pnpm-or-cargo
 */
const passesRepositoriesWithoutPnpmOrCargo = Effect.gen(
  function* passesRepositoriesWithoutPnpmOrCargo() {
    const withoutPnpm = yield* findingsFor({
      "package-lock.json": "{}\n",
      "Cargo.toml": ROOT_MANIFEST,
    });
    const withoutCargo = yield* findingsFor({
      "pnpm-workspace.yaml": PNPM_ONLY,
      "docs/setup.md": `${INSTALLER} toolchain install で入れる。\n`,
      "scripts/setup.sh": `${INSTALLER} toolchain install\n`,
    });

    expect([...withoutPnpm, ...withoutCargo]).toStrictEqual([]);
  },
);

layer(fixtureLayer)("files pnpm makes unneeded", (it) => {
  it.effect(
    "flags other lockfiles, member Cargo.lock files, .cargo/config, a pnpm-only .cargo/config.toml and .pnpm, and keeps the lockfile of a workspace inside the root workspace",
    () => flagsFilesPnpmReplaces,
  );

  it.effect(
    "keeps the bun.lock that Claude Code installs a plugin's dependencies from, and flags every other lockfile",
    () => keepsLockfilesOfPlugins,
  );

  it.effect(
    "flags toolchain installs, crate fetches, cargo installs and mise Rust tools once pnpm manages Cargo",
    () => flagsToolchainSetup,
  );

  it.effect(
    "keeps the Cargo.lock of a Cargo workspace below the root and flags its .pnpm once",
    () => keepsLockfilesOfNestedWorkspaces,
  );

  it.effect("flags crates in a pnpm workspace without cargo.enabled", () => flagsCratesOutsidePnpm);

  it.effect(
    "passes repositories without a pnpm workspace or without crates",
    () => passesRepositoriesWithoutPnpmOrCargo,
  );
});
