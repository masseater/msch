import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { describe, expect, it as plain } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import {
  bundledEntries,
  checkPluginDependencies,
  modDirectoriesOf,
} from "./plugin-dependencies.ts";

const PLUGIN = '{ "name": "plugin" }\n';

const asksForALockfileOnlyWhereDependenciesNeedInstalling = Effect.gen(
  function* asksForALockfileOnlyWhereDependenciesNeedInstalling() {
    const root = yield* gitRepositoryWith({
      "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
      "package.json": '{ "name": "root", "private": true }\n',
      "plugins/with-dependencies/package.json":
        '{ "name": "with-dependencies", "private": true, "dependencies": { "dep": "1.0.0" } }\n',
      "plugins/with-dependencies/.claude-plugin/plugin.json": PLUGIN,
      "plugins/without/package.json": '{ "name": "without", "private": true }\n',
      "plugins/without/.claude-plugin/plugin.json": PLUGIN,
      "plugins/from-npm/package.json":
        '{ "name": "from-npm", "dependencies": { "dep": "catalog:" }, "devDependencies": { "tool": "workspace:*" } }\n',
      "plugins/from-npm/.claude-plugin/plugin.json": PLUGIN,
      "plugins/library/package.json":
        '{ "name": "library", "private": true, "dependencies": { "dep": "1.0.0" } }\n',
    });
    const files = yield* RepositoryFiles;
    const problems = yield* checkPluginDependencies(root);
    expect(
      pipe(
        problems,
        Arr.map(({ file, rule }) => `${files.relative(root, file)} ${rule}`),
      ),
    ).toStrictEqual(["plugins/with-dependencies/package.json plugin-dependencies"]);
  },
);

layer(Layer.merge(fixtureLayer, nodeServices))("plugin dependencies", (it) => {
  it.effect(
    "asks for bun.lock only from a git plugin that has dependencies",
    () => asksForALockfileOnlyWhereDependenciesNeedInstalling,
  );
});

describe("bundledEntries", () => {
  plain(
    "leaves out tests, specs and the files of a mod, which Claude Code runs without Node",
    () => {
      expect(
        bundledEntries(
          [
            "hooks/register.tsx",
            "hooks/lib/state.ts",
            "related/hook.ts",
            "related/hook.test.ts",
            "skills/pages/scripts/build.spec.ts",
            "skills/pages/scripts/build.ts",
            "README.md",
          ],
          modDirectoriesOf('{ "modules": ["./register.tsx"] }'),
        ),
      ).toStrictEqual(["related/hook.ts", "skills/pages/scripts/build.ts"]);
    },
  );

  plain("keeps every source when the hooks file lists no modules", () => {
    expect(modDirectoriesOf('{ "hooks": {} }')).toStrictEqual([]);
    expect(modDirectoriesOf("not json")).toStrictEqual([]);
    expect(modDirectoriesOf('{ "modules": ["./mod/register.tsx"] }')).toStrictEqual(["hooks/mod/"]);
  });
});
