import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, String as Str, pipe } from "effect";
import { describe, expect, it as plain } from "vite-plus/test";

import { checkPluginDependencies } from "./plugin-dependencies.ts";
import { bundledEntries } from "./plugin-install.ts";

/** @hime5 msch.plugin-dependencies.test.plugin */
const PLUGIN = '{ "name": "plugin" }\n';

/** @hime5 msch.plugin-dependencies.test.dependencies */
const DEPENDENCIES = '"private": true, "dependencies": { "dep": "1.0.0" } }\n';

/** @hime5 msch.plugin-dependencies.test.linking-installer */
const LINKING_INSTALLER =
  'mkdir -p "$CLAUDE_PLUGIN_DATA/node_modules"\nln -s "$CLAUDE_PLUGIN_DATA/node_modules" "$CLAUDE_PLUGIN_ROOT/node_modules"\n';

/** @hime5 msch.plugin-dependencies.test.asks-for-installer */
const asksForTheInstallerOnlyWhereDependenciesNeedInstalling = Effect.gen(
  function* asksForTheInstallerOnlyWhereDependenciesNeedInstalling() {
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

/** @hime5 msch.plugin-dependencies.test.runs-installer */
const runsTheInstallerOfEachPlugin = Effect.gen(function* runsTheInstallerOfEachPlugin() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
    "package.json": '{ "name": "root", "private": true }\n',
    "plugins/broken/package.json": `{ "name": "broken", ${DEPENDENCIES}`,
    "plugins/broken/.claude-plugin/plugin.json": PLUGIN,
    "plugins/broken/hooks/install-deps.sh": 'echo "registry unreachable" >&2\n',
    "plugins/linked/package.json": `{ "name": "linked", ${DEPENDENCIES}`,
    "plugins/linked/.claude-plugin/plugin.json": PLUGIN,
    "plugins/linked/hooks/install-deps.sh": LINKING_INSTALLER,
    "plugins/linked/hooks/start.ts": 'import { loaded } from "dep";\n\nconsole.log(loaded);\n',
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkPluginDependencies(root);

  expect(
    pipe(
      problems,
      Arr.map(({ file, message }) => [
        files.relative(root, file),
        Str.includes("registry unreachable")(message),
        Str.startsWith("dep cannot be resolved")(message),
      ]),
    ),
  ).toStrictEqual([
    ["plugins/broken/package.json", true, false],
    ["plugins/linked/package.json", false, true],
  ]);
});

layer(Layer.merge(fixtureLayer, nodeServices))("plugin dependencies", (it) => {
  it.effect(
    "asks for the installer only from a git plugin that has dependencies",
    () => asksForTheInstallerOnlyWhereDependenciesNeedInstalling,
  );

  it.effect(
    "reports an installer that links no node_modules with what it printed, and imports that the installed dependencies leave unresolved",
    () => runsTheInstallerOfEachPlugin,
  );
});

describe("bundledEntries", () => {
  plain(
    "leaves out tests, specs, test-only scripts and the files of a mod, which Claude Code runs without Node",
    () => {
      expect(
        bundledEntries(
          [
            "hooks/register.tsx",
            "hooks/lib/state.ts",
            "related/hook.ts",
            "related/hook.test.ts",
            "related/hook.test.kit.ts",
            "skills/pages/scripts/build.spec.ts",
            "skills/pages/scripts/build.ts",
            "README.md",
          ],
          ["hooks/"],
        ),
      ).toStrictEqual(["related/hook.ts", "skills/pages/scripts/build.ts"]);
    },
  );

  plain(
    "leaves out the plugin definition and tool configs, which only development tools load",
    () => {
      expect(
        bundledEntries(
          ["plugin.ts", "drizzle.config.ts", "vite.config.mts", "hooks/prompt.ts"],
          [],
        ),
      ).toStrictEqual(["hooks/prompt.ts"]);
    },
  );
});
