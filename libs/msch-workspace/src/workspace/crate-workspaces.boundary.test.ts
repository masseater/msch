import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { crateWorkspaces } from "./crate-workspaces.ts";

/** @hime5 msch.test.crate-workspaces.crate */
const CRATE = `[package]\nname = "crate"\n`;

const manifest = (name: string, isPrivate: boolean): string =>
  `{ "name": "${name}", "private": ${String(isPrivate)} }`;

/** @hime5 msch.test.crate-workspaces.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "libs/core/package.json": manifest("core", true),
  "libs/core/Cargo.toml": CRATE,
  "libs/core/vite.config.ts": "export default { run: { tasks: { bench: 'cargo bench' } } };\n",
  "libs/core/src/lib.rs": "pub fn core() {}\n",
  "libs/addon/package.json": manifest("addon", true),
  "libs/addon/Cargo.toml": CRATE,
  "libs/addon/src/index.ts": "export const addon = 1;\n",
  "libs/shipped/package.json": manifest("shipped", false),
  "libs/shipped/Cargo.toml": CRATE,
  "libs/own/package.json": manifest("own", true),
  "libs/own/Cargo.toml": CRATE,
  "libs/own/vite.config.ts": `export default { run: { tasks: { "cargo-test": "true" } } };\n`,
  "libs/plain/package.json": manifest("plain", true),
};

/** @hime5 msch.test.crate-workspaces.finds */
const findsCrates = Effect.gen(function* findsCrates() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const found = yield* crateWorkspaces(root);

  expect(found).toStrictEqual(["libs/core"]);
});

layer(fixtureLayer)("crateWorkspaces", (it) => {
  it.effect(
    "finds the private workspaces with a Cargo.toml, no TypeScript source and no cargo-test task of their own",
    () => findsCrates,
  );
});
