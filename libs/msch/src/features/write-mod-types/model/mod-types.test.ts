import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { writeModTypes } from "./mod-types.ts";
import { TYPES, binaryWith } from "./zstd.test.support.ts";

const WRITTEN = `// Written by Claude Code 2.1.0.\n${TYPES}`;
const TYPES_FILE = "plugins/mod/.claude-plugin/types/claude-code/index.d.ts";

const repositoryWithMod = Effect.gen(function* repositoryWithMod() {
  const root = yield* gitRepositoryWith({
    ".gitignore": "node_modules\n.claude-plugin/types/\n",
    "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
    "package.json": '{ "name": "root", "private": true }\n',
    "plugins/mod/package.json": '{ "name": "mod", "private": true }\n',
    "plugins/mod/.claude-plugin/plugin.json": '{ "name": "mod" }\n',
    "plugins/mod/hooks/hooks.json": '{ "modules": ["./register.ts"] }\n',
    "plugins/mod/hooks/register.ts": "export const register = () => 1;\n",
  });
  const files = yield* RepositoryFiles;
  const fileSystem = yield* FileSystem.FileSystem;
  const cli = files.join(root, "node_modules/@anthropic-ai/claude-code");
  yield* fileSystem.makeDirectory(files.join(cli, "bin"), { recursive: true });
  yield* files.writeFile(files.join(cli, "package.json"), '{ "version": "2.1.0" }\n');
  const binary = yield* binaryWith([TYPES]);
  yield* fileSystem.writeFile(files.join(cli, "bin/claude.exe"), binary);
  return root;
});

const writesTheTypesBesideTheMod = Effect.gen(function* writesTheTypesBesideTheMod() {
  const root = yield* repositoryWithMod;
  const files = yield* RepositoryFiles;
  yield* writeModTypes(root);
  const written = yield* files.readFile(files.join(root, TYPES_FILE));

  expect(written).toStrictEqual(Option.some(WRITTEN));
});

layer(Layer.merge(fixtureLayer, nodeServices))("mod types", (it) => {
  it.effect(
    "writes the claude-code declarations of the installed Claude Code beside each mod",
    () => writesTheTypesBesideTheMod,
  );
});
