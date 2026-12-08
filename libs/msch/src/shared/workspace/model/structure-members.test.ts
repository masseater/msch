import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { pluginWorkspaces, sourcePlugins, structureMembers } from "./structure-members.ts";

/**
 * Case where the root and Claude Code plugins are left out of the workspaces whose structure is
 * checked.
 * @hime5 msch.test.structure-members.keeps-workspaces
 */
const keepsWorkspaces = Effect.gen(function* keepsWorkspaces() {
  const root = yield* directoryWith({
    "apps/web/package.json": `{ "name": "web" }`,
    "plugins/sample/package.json": `{ "name": "sample" }`,
    "plugins/sample/.claude-plugin/plugin.json": `{ "name": "sample" }`,
  });
  const members = yield* structureMembers(root, [".", "apps/web", "plugins/sample"]);

  expect(members).toStrictEqual(["apps/web"]);
});

/**
 * Case where only workspaces with a Claude Code plugin manifest are listed as plugins.
 * @hime5 msch.test.structure-members.finds-plugins
 */
const findsPlugins = Effect.gen(function* findsPlugins() {
  const root = yield* directoryWith({
    "apps/web/package.json": `{ "name": "web" }`,
    "plugins/sample/package.json": `{ "name": "sample" }`,
    "plugins/sample/.claude-plugin/plugin.json": `{ "name": "sample" }`,
  });
  const plugins = yield* pluginWorkspaces(root, [".", "apps/web", "plugins/sample"]);

  expect(plugins).toStrictEqual(["plugins/sample"]);
});

/**
 * Case where only private plugins, which Claude Code installs from the repository, are listed,
 * while published ones are left out.
 * @hime5 msch.test.structure-members.finds-source-plugins
 */
const findsSourcePlugins = Effect.gen(function* findsSourcePlugins() {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
    "plugins/source/package.json": `{ "name": "source", "private": true }`,
    "plugins/source/.claude-plugin/plugin.json": `{ "name": "source" }`,
    "plugins/npm/package.json": `{ "name": "npm" }`,
    "plugins/npm/.claude-plugin/plugin.json": `{ "name": "npm" }`,
  });
  const plugins = yield* sourcePlugins(root, ["plugins/npm", "plugins/source"]);

  expect(plugins).toStrictEqual(["plugins/source"]);
});

layer(fixtureLayer)("plugin workspaces", (it) => {
  it.effect("lists only the workspaces that are Claude Code plugins", () => findsPlugins);

  it.effect(
    "lists only the plugins that Claude Code installs from the repository, because a published plugin installs from npm",
    () => findsSourcePlugins,
  );
});

layer(fixtureLayer)("structure members", (it) => {
  it.effect(
    "leaves out the root and every Claude Code plugin, whose layout Claude Code fixes",
    () => keepsWorkspaces,
  );
});
