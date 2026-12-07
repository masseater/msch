import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { writePluginDefinitions } from "./plugin-definition.ts";

const DEFINITION = `export const plugin = {
  entry: import.meta.url,
  hooks: [{ entry: new URL("./hooks/stop.ts", import.meta.url).href, on: { Stop: {} }, run: () => 0 }],
  manifest: { license: "MIT" },
};
`;

const PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "license": "MIT"
}
`;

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

const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/guard/package.json":
    '{ "name": "@scope/guard", "private": true, "description": "Guards the session." }\n',
  "plugins/guard/plugin.ts": DEFINITION,
  "plugins/plain/package.json": '{ "name": "plain", "private": true }\n',
};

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

layer(fixtureLayer)("plugin.json and the hooks file follow plugin.ts", (it) => {
  it.effect("writes the files of each plugin definition", () => writesTheFilesOfEachDefinition);

  it.effect("reports a definition it cannot load", () => reportsADefinitionItCannotLoad);
});
