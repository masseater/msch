import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { crateEdits } from "./crate-versions.ts";

const manifestAt = (version: string): string =>
  `[package]\nname = "linter"\nversion = "${version}"\nedition = "2024"\n`;

const lockAt = (version: string): string =>
  `version = 4\n\n[[package]]\nname = "linter"\nversion = "${version}"\n`;

const editsFor = Effect.fn(function* editsFor(directory: string) {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({
    "libs/linter/package.json": '{ "name": "@scope/linter", "version": "0.1.0" }\n',
    "libs/linter/crate/Cargo.toml": manifestAt("0.1.0"),
    "Cargo.lock": lockAt("0.1.0"),
  });
  return yield* crateEdits([{ from: "0.1.0", to: "0.2.0", directory }]).pipe(
    Effect.provideService(RepositoryFiles, {
      ...files,
      readFile: (file) => files.readFile(files.join(root, file)),
    }),
  );
});

/** @hime5 msch.test.crate-versions.raises-crate-directory */
const raisesCrateDirectory = Effect.gen(function* raisesCrateDirectory() {
  const edits = yield* editsFor("libs/linter");

  expect(edits).toStrictEqual([
    { path: "libs/linter/crate/Cargo.toml", text: manifestAt("0.2.0") },
    { path: "Cargo.lock", text: lockAt("0.2.0") },
  ]);
});

layer(fixtureLayer)("crate versions", (it) => {
  it.effect("raises the crate in the crate directory of a workspace with its lock entry", () =>
    raisesCrateDirectory.pipe(Effect.scoped),
  );
});
