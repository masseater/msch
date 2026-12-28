import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { pluginWorkspaces, splitPlugins, structureMembers } from "./structure-members.ts";

/** @hime5 msch.test.structure-members.keeps-workspaces */
const keepsWorkspaces = Effect.gen(function* keepsWorkspaces() {
  const root = yield* directoryWith({
    "apps/web/package.json": `{ "name": "web" }`,
    "plugins/sample/package.json": `{ "name": "sample" }`,
    "plugins/sample/.claude-plugin/plugin.json": `{ "name": "sample" }`,
  });
  const members = yield* structureMembers(root, [".", "apps/web", "plugins/sample"]);

  expect(members).toStrictEqual(["apps/web"]);
});

/** @hime5 msch.test.structure-members.finds-plugins */
const findsPlugins = Effect.gen(function* findsPlugins() {
  const root = yield* directoryWith({
    "apps/web/package.json": `{ "name": "web" }`,
    "plugins/sample/package.json": `{ "name": "sample" }`,
    "plugins/sample/.claude-plugin/plugin.json": `{ "name": "sample" }`,
  });
  const plugins = yield* pluginWorkspaces(root, [".", "apps/web", "plugins/sample"]);

  expect(plugins).toStrictEqual(["plugins/sample"]);
});

/** @hime5 msch.test.structure-members.splits-plugins */
const dividesPlugins = Effect.gen(function* dividesPlugins() {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
    "plugins/source/package.json": `{ "name": "source", "private": true }`,
    "plugins/source/.claude-plugin/plugin.json": `{ "name": "source" }`,
    "plugins/npm/package.json": `{ "name": "npm" }`,
    "plugins/npm/.claude-plugin/plugin.json": `{ "name": "npm" }`,
  });
  const plugins = yield* splitPlugins(root, ["plugins/npm", "plugins/source"]);

  expect(plugins).toStrictEqual({ source: ["plugins/source"], packaged: ["plugins/npm"] });
});

layer(fixtureLayer)("plugin workspaces", (it) => {
  it.effect("lists only the workspaces that are Claude Code plugins", () => findsPlugins);

  it.effect(
    "separates the plugins that Claude Code installs from the repository from the ones it installs from npm",
    () => dividesPlugins,
  );
});

layer(fixtureLayer)("structure members", (it) => {
  it.effect(
    "leaves out the root and every Claude Code plugin, whose layout Claude Code fixes",
    () => keepsWorkspaces,
  );
});
