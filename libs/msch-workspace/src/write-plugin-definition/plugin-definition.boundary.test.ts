import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { writePluginDefinitions } from "./plugin-definition.ts";

/** @hime5 msch.test.plugin-definition.definition */
const DEFINITION = `export const plugin = {
  entry: import.meta.url,
  hooks: [{ entry: new URL("./hooks/stop.ts", import.meta.url).href, on: { Stop: {} }, run: () => 0 }],
  manifest: { license: "MIT" },
};
`;

/** @hime5 msch.test.plugin-definition.plugin-json */
const PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-definition.hooks-json */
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

/** @hime5 msch.test.plugin-definition.portable-hooks-json */
const PORTABLE_HOOKS_JSON = `{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json",
  "hooks": {
    "Stop": [
      {
        "command": "node",
        "args": ["\${PLUGIN_ROOT}/hooks/stop.ts"]
      }
    ]
  }
}
`;

/** @hime5 msch.test.plugin-definition.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/guard/package.json":
    '{ "name": "@scope/guard", "private": true, "description": "Guards the session." }\n',
  "plugins/guard/plugin.ts": DEFINITION,
  "plugins/plain/package.json": '{ "name": "plain", "private": true }\n',
};

/** @hime5 msch.test.plugin-definition.writes-the-files-of-each-definition */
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
    "plugins/guard/plugin.json",
    "plugins/guard/hooks.json",
  ]);
  expect(pipe(written, Arr.map(Option.getOrNull))).toStrictEqual([
    PLUGIN_JSON,
    HOOKS_JSON,
    PORTABLE_HOOKS_JSON,
  ]);
  expect(second).toStrictEqual([]);
});

/** @hime5 msch.test.plugin-definition.reports-a-definition-it-cannot-load */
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

/** @hime5 msch.test.plugin-definition.antigravity-manifest */
const ANTIGRAVITY_MANIFEST = "plugins/guard/.antigravity-plugin/plugin.json";

/** @hime5 msch.test.plugin-definition.reports-a-leftover-antigravity-manifest */
const reportsALeftoverAntigravityManifest = Effect.gen(
  function* reportsALeftoverAntigravityManifest() {
    const files = yield* RepositoryFiles;
    const root = yield* directoryWith({ ...REPOSITORY, [ANTIGRAVITY_MANIFEST]: PLUGIN_JSON });
    yield* writePluginDefinitions(root);
    const problems = yield* writePluginDefinitions(root);

    expect(
      pipe(
        problems,
        Arr.map(({ file }) => files.relative(root, file)),
      ),
    ).toStrictEqual([ANTIGRAVITY_MANIFEST]);
  },
);

/** @hime5 msch.test.plugin-definition.keeps-an-antigravity-manifest-that-is-asked-for */
const keepsAnAntigravityManifestThatIsAskedFor = Effect.gen(
  function* keepsAnAntigravityManifestThatIsAskedFor() {
    const files = yield* RepositoryFiles;
    const root = yield* directoryWith({
      ...REPOSITORY,
      "plugins/guard/plugin.ts": `${DEFINITION}Object.assign(plugin, { rootHooks: "antigravity" });\n`,
    });
    yield* writePluginDefinitions(root);
    const problems = yield* writePluginDefinitions(root);
    const written = yield* files.exists(files.join(root, ANTIGRAVITY_MANIFEST));

    expect(problems).toStrictEqual([]);
    expect(written).toBe(true);
  },
);

/** @hime5 msch.test.plugin-definition.published-plugin-json */
const PUBLISHED_PLUGIN_JSON = `{
  "name": "guard",
  "description": "Guards the session.",
  "version": "1.2.0",
  "license": "MIT"
}
`;

/** @hime5 msch.test.plugin-definition.writes-the-version-of-a-published-package */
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
    "reports an Antigravity manifest that plugin.ts no longer asks for",
    () => reportsALeftoverAntigravityManifest,
  );

  it.effect(
    "keeps an Antigravity manifest that plugin.ts asks for",
    () => keepsAnAntigravityManifestThatIsAskedFor,
  );

  it.effect(
    "writes the package version into a published plugin's manifest",
    () => writesTheVersionOfAPublishedPackage,
  );
});
