import { layer } from "@effect/vitest";
import { run } from "@r_masseater/node-repo/process";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Config, Effect, FileSystem, Layer } from "effect";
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

/** @hime5 msch.test.derive-cargo.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.test.derive-cargo.rustup */
const RUSTUP = `#!/bin/sh
if [ "$RUSTUP_AUTO_INSTALL" != 0 ]; then
  touch "$(dirname "$0")/installed"
fi
echo "error: the toolchain is not installed" >&2
exit 1
`;

/** @hime5 msch.test.derive-cargo.load */
const LOAD = `import { Effect } from "${import.meta.resolve("effect")}";

import { nodeRepositoryFiles } from "${import.meta.resolve("@r_masseater/repo-kit/node-repository-files")}";
import { cargoInputs } from "${import.meta.dirname}/derive.ts";

console.log(JSON.stringify(await cargoInputs({ directory: import.meta.dirname }).pipe(Effect.provide(nodeRepositoryFiles), Effect.runPromise)));
`;

/** @hime5 msch.test.derive-cargo.services */
const servicesLayer = Layer.provideMerge(fixtureLayer, nodeServicesLayer);

/** @hime5 msch.test.derive-cargo.tracks-every-read */
const nestedTracksEveryRead = Effect.gen(function* nestedTracksEveryRead() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages: []\n",
    "tools/nested/Cargo.lock": LOCK,
    "tools/nested/Cargo.toml": CRATE,
    "tools/nested/src/lib.rs": "",
  });
  const inputs = yield* cargoInputs({ directory: files.join(root, "tools/nested") });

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

/** @hime5 msch.test.derive-cargo.installs-nothing */
const installsNothing = Effect.gen(function* installsNothing() {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "Cargo.lock": LOCK,
    "Cargo.toml": CRATE,
    "bin/cargo": RUSTUP,
    "load.ts": LOAD,
    "src/lib.rs": "",
  });
  const bin = files.join(root, "bin");
  yield* fs.chmod(files.join(bin, "cargo"), EXECUTABLE_MODE);
  const path = yield* Config.String("PATH");
  const inputs = yield* run("node", ["load.ts"], { cwd: root, env: { PATH: `${bin}:${path}` } });
  const isInstalled = yield* files.exists(files.join(bin, "installed"));

  expect(inputs).toBe('[{"auto":true},{"pattern":"!target/**","base":"workspace"}]');
  expect(isInstalled).toBe(false);
});

layer(servicesLayer)("the inputs of a cargo task", (it) => {
  it.effect(
    "are every file read outside its build output when the cargo workspace is not at the root of the pnpm workspace",
    () => nestedTracksEveryRead,
  );

  it.effect("know the files that the extras name, ignored ones too", () => findsRequested);

  it.effect(
    "are every file read, and rustup installs nothing, when the toolchain is missing",
    () => installsNothing,
  );
});
