import { layer } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { structureMembers } from "./structure-members.ts";

const keepsWorkspaces = Effect.gen(function* keepsWorkspaces() {
  const root = yield* directoryWith({
    "apps/web/package.json": `{ "name": "web" }`,
    "plugins/sample/package.json": `{ "name": "sample" }`,
    "plugins/sample/.claude-plugin/plugin.json": `{ "name": "sample" }`,
  });
  const members = yield* structureMembers(root, [".", "apps/web", "plugins/sample"]);
  expect(members).toStrictEqual(["apps/web"]);
});

layer(fixtureLayer)("structure members", (it) => {
  it.effect(
    "leaves out the root and every Claude Code plugin, whose layout Claude Code fixes",
    () => keepsWorkspaces,
  );
});
