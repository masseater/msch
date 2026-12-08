import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { writePluginDefinitions } from "./plugin-definition.ts";

/** @hime5 msch.test.plugin-definition.definition Plugin definition with one stop hook, as a plugin writes it in TypeScript. */
const DEFINITION = `export const plugin = {
  entry: import.meta.url,
  hooks: [{ entry: new URL("./hooks/stop.ts", import.meta.url).href, on: { Stop: {} }, run: () => 0 }],
  manifest: { license: "MIT" },
};
`;

/** @hime5 msch.test.plugin-definition.plugin-json Plugin manifest expected from the definition. */
const PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-definition.hooks-json Claude Code hooks config expected from the definition. */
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

/** @hime5 msch.test.plugin-definition.antigravity-hooks-json Antigravity hooks config expected from the definition. */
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

/** @hime5 msch.test.plugin-definition.repository Fixture repository with one plugin that has a definition and one that has none. */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/guard/package.json":
    '{ "name": "@scope/guard", "private": true, "description": "Guards the session." }\n',
  "plugins/guard/plugin.ts": DEFINITION,
  "plugins/plain/package.json": '{ "name": "plain", "private": true }\n',
};

/** @hime5 msch.test.plugin-definition.writes-the-files-of-each-definition Expects the manifest and hooks files written from a definition, and nothing more on a second run. */
const writesTheFilesOfEachDefinition = Effect.gen(function* writesTheFilesOfEachDefinition() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith(REPOSITORY);
  const first = yield* writePluginDefinitions(root);
  const written = yield* Effect.forEach(
    [
      "plugins/guard/.claude-plugin/plugin.json",
      "plugins/guard/hooks/hooks.json",
      "plugins/guard/hooks.json",
    ],
    (path) => files.readFile(files.join(root, path)),
    { concurrency: "unbounded" },
  );
  const second = yield* writePluginDefinitions(root);

  expect(
    pipe(
      first,
      Arr.map(({ file }) => files.relative(root, file)),
    ),
  ).toStrictEqual([
    "plugins/guard/.claude-plugin/plugin.json",
    "plugins/guard/hooks/hooks.json",
    "plugins/guard/.antigravity-plugin/plugin.json",
    "plugins/guard/hooks.json",
  ]);
  expect(pipe(written, Arr.map(Option.getOrNull))).toStrictEqual([
    PLUGIN_JSON,
    HOOKS_JSON,
    ANTIGRAVITY_HOOKS_JSON,
  ]);
  expect(second).toStrictEqual([]);
});

/** @hime5 msch.test.plugin-definition.reports-a-definition-it-cannot-load Expects a finding for a definition that lacks what a plugin needs. */
const reportsADefinitionItCannotLoad = Effect.gen(function* reportsADefinitionItCannotLoad() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({
    ...REPOSITORY,
    "plugins/guard/plugin.ts": "export const plugin = {};\n",
  });
  const problems = yield* writePluginDefinitions(root);

  expect(
    pipe(
      problems,
      Arr.map(({ file }) => files.relative(root, file)),
    ),
  ).toStrictEqual(["plugins/guard/plugin.ts"]);
});

/** @hime5 msch.test.plugin-definition.published-plugin-json Plugin manifest expected from the definition when the package is published at 1.2.0. */
const PUBLISHED_PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "version": "1.2.0",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-definition.writes-the-version-of-a-published-package Expects the package version in the manifest of a plugin that is published on npm. */
const writesTheVersionOfAPublishedPackage = Effect.gen(
  function* writesTheVersionOfAPublishedPackage() {
    const files = yield* RepositoryFiles;
    const root = yield* directoryWith({
      ...REPOSITORY,
      "plugins/guard/package.json":
        '{ "name": "@scope/guard", "version": "1.2.0", "description": "Guards the session." }\n',
    });
    yield* writePluginDefinitions(root);
    const written = yield* files.readFile(
      files.join(root, "plugins/guard/.claude-plugin/plugin.json"),
    );

    expect(Option.getOrNull(written)).toStrictEqual(PUBLISHED_PLUGIN_JSON);
  },
);

layer(fixtureLayer)("plugin.json and the hooks file follow plugin.ts", (it) => {
  it.effect("writes the files of each plugin definition", () => writesTheFilesOfEachDefinition);

  it.effect("reports a definition it cannot load", () => reportsADefinitionItCannotLoad);

  it.effect(
    "writes the package version into a published plugin's manifest",
    () => writesTheVersionOfAPublishedPackage,
  );
});
