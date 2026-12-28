import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { PluginDefinitionUnloadable, pluginEdits } from "./plugin-versions.ts";
import type { Raise } from "./raise.ts";

/** @hime5 msch.test.plugin-versions.definition */
const DEFINITION = `export const plugin = {
  entry: import.meta.url,
  hooks: [{ entry: new URL("./hooks/stop.ts", import.meta.url).href, on: { Stop: {} }, run: () => 0 }],
  manifest: { license: "MIT" },
};
`;

/** @hime5 msch.test.plugin-versions.hooks-json */
const HOOKS_JSON = `{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["\${CLAUDE_PLUGIN_ROOT}/hooks/stop.ts"]
          }
        ]
      }
    ]
  }
}
`;

/** @hime5 msch.test.plugin-versions.antigravity-hooks-json */
const ANTIGRAVITY_HOOKS_JSON = `{
  "hooks/stop": {
    "Stop": [
      {
        "type": "command",
        "command": "node ./hooks/stop.ts"
      }
    ]
  }
}
`;

/** @hime5 msch.test.plugin-versions.old-claude-plugin-json */
const OLD_CLAUDE_PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "version": "0.3.0",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-versions.new-claude-plugin-json */
const NEW_CLAUDE_PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "version": "0.3.1",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-versions.old-antigravity-plugin-json */
const OLD_ANTIGRAVITY_PLUGIN_JSON = `{
  "$schema": "https://antigravity.google/schemas/v1/plugin.json",
  "name": "guard",
  "description": "Guards the session.",
  "version": "0.3.0",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-versions.new-antigravity-plugin-json */
const NEW_ANTIGRAVITY_PLUGIN_JSON = `{
  "$schema": "https://antigravity.google/schemas/v1/plugin.json",
  "name": "guard",
  "description": "Guards the session.",
  "version": "0.3.1",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-versions.new-portable-plugin-json */
const NEW_PORTABLE_PLUGIN_JSON = `{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "guard",
  "description": "Guards the session.",
  "version": "0.3.1",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-versions.bumped-manifest */
const BUMPED_MANIFEST =
  '{ "name": "@scope/guard", "version": "0.3.1", "description": "Guards the session." }\n';

const manifestPath = (directory: string): string => {
  if (directory === ".") {
    return "package.json";
  }
  return `${directory}/package.json`;
};

const guardRaise = (directory: string): Raise => ({
  name: "@scope/guard",
  directory,
  from: "0.3.0",
  to: "0.3.1",
  reasons: [],
  manifest: {
    path: manifestPath(directory),
    text: BUMPED_MANIFEST,
  },
});

/** @hime5 msch.test.plugin-versions.regenerates-changed-manifests */
const regeneratesChangedManifests = Effect.gen(function* regeneratesChangedManifests() {
  const root = yield* directoryWith({
    "libs/guard/package.json":
      '{ "name": "@scope/guard", "version": "0.3.0", "description": "Guards the session." }\n',
    "libs/guard/plugin.ts": DEFINITION,
    "libs/guard/.claude-plugin/plugin.json": OLD_CLAUDE_PLUGIN_JSON,
    "libs/guard/hooks/hooks.json": HOOKS_JSON,
    "libs/guard/.antigravity-plugin/plugin.json": OLD_ANTIGRAVITY_PLUGIN_JSON,
    "libs/guard/hooks.json": ANTIGRAVITY_HOOKS_JSON,
    "libs/plain/package.json": '{ "name": "@scope/plain", "version": "1.0.0" }\n',
  });
  const edits = yield* pluginEdits(
    [
      guardRaise("libs/guard"),
      {
        name: "@scope/plain",
        directory: "libs/plain",
        from: "1.0.0",
        to: "1.1.0",
        reasons: [],
        manifest: {
          path: "libs/plain/package.json",
          text: '{ "name": "@scope/plain", "version": "1.1.0" }\n',
        },
      },
    ],
    root,
  );

  expect(edits).toStrictEqual([
    { path: "libs/guard/.claude-plugin/plugin.json", text: NEW_CLAUDE_PLUGIN_JSON },
    { path: "libs/guard/.antigravity-plugin/plugin.json", text: NEW_ANTIGRAVITY_PLUGIN_JSON },
    { path: "libs/guard/plugin.json", text: NEW_PORTABLE_PLUGIN_JSON },
  ]);
});

/** @hime5 msch.test.plugin-versions.uses-root-relative-paths */
const usesRootRelativePaths = Effect.gen(function* usesRootRelativePaths() {
  const root = yield* directoryWith({
    "package.json":
      '{ "name": "@scope/guard", "version": "0.3.0", "description": "Guards the session." }\n',
    "plugin.ts": DEFINITION,
    ".claude-plugin/plugin.json": OLD_CLAUDE_PLUGIN_JSON,
    "hooks/hooks.json": HOOKS_JSON,
    ".antigravity-plugin/plugin.json": OLD_ANTIGRAVITY_PLUGIN_JSON,
    "hooks.json": ANTIGRAVITY_HOOKS_JSON,
  });
  const edits = yield* pluginEdits([guardRaise(".")], root);

  expect(edits).toStrictEqual([
    { path: ".claude-plugin/plugin.json", text: NEW_CLAUDE_PLUGIN_JSON },
    { path: ".antigravity-plugin/plugin.json", text: NEW_ANTIGRAVITY_PLUGIN_JSON },
    { path: "plugin.json", text: NEW_PORTABLE_PLUGIN_JSON },
  ]);
});

/** @hime5 msch.test.plugin-versions.fails-when-definition-cannot-be-loaded */
const failsWhenDefinitionCannotBeLoaded = Effect.gen(function* failsWhenDefinitionCannotBeLoaded() {
  const root = yield* directoryWith({
    "libs/guard/package.json": BUMPED_MANIFEST,
    "libs/guard/plugin.ts": "export const plugin = {};\n",
  });
  const error = yield* Effect.flip(pluginEdits([guardRaise("libs/guard")], root));

  expect(error).toBeInstanceOf(PluginDefinitionUnloadable);
  expect(error.file).toBe("libs/guard/plugin.ts");
});

layer(fixtureLayer)("pluginEdits", (it) => {
  it.effect(
    "regenerates .claude-plugin and .antigravity-plugin manifests for bumped plugin workspaces",
    () => regeneratesChangedManifests,
  );

  it.effect("produces root-relative paths for root plugin workspaces", () => usesRootRelativePaths);

  it.effect(
    "fails with PluginDefinitionUnloadable when plugin.ts cannot be loaded",
    () => failsWhenDefinitionCannotBeLoaded,
  );
});
