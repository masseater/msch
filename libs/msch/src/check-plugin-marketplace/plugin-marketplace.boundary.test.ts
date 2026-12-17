import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPluginMarketplace } from "./plugin-marketplace.ts";

/** @hime5 msch.plugin-marketplace.test.marketplace */
const MARKETPLACE = `{
  "name": "example-dev",
  "owner": {
    "name": "owner",
    "url": "https://example.com"
  },
  "metadata": {
    "description": "Plugins of the example."
  },
  "plugins": [
    {
      "name": "local",
      "source": "./libs/local",
      "description": "Runs only from the repository."
    },
    {
      "name": "shipped",
      "source": {
        "source": "npm",
        "package": "@scope/shipped"
      },
      "description": "Ships on npm."
    }
  ]
}
`;

/** @hime5 msch.plugin-marketplace.test.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "package.json":
    '{ "name": "example.dev", "private": true, "description": "Plugins of the example.", "author": { "name": "owner", "url": "https://example.com" } }\n',
  "libs/local/package.json":
    '{ "name": "local", "private": true, "description": "Runs only from the repository." }\n',
  "libs/local/.claude-plugin/plugin.json": '{ "name": "local" }\n',
  "libs/shipped/package.json":
    '{ "name": "@scope/shipped", "description": "Ships on npm.", "publishConfig": {} }\n',
  "libs/shipped/.claude-plugin/plugin.json": '{ "name": "shipped" }\n',
  "libs/plain/package.json": '{ "name": "plain", "private": true, "description": "No plugin." }\n',
};

/** @hime5 msch.plugin-marketplace.test.known-marketplaces-settings */
const KNOWN_MARKETPLACES_SETTINGS = `{
  "extraKnownMarketplaces": {
    "example-dev": {
      "source": {
        "source": "github",
        "repo": "owner/example.dev"
      }
    },
    "owner": {
      "source": {
        "source": "github",
        "repo": "owner/skills"
      }
    },
    "external": {
      "source": {
        "source": "github",
        "repo": "external/skills"
      }
    },
    "local-mirror": {
      "source": {
        "source": "directory",
        "path": "./mirror"
      }
    }
  }
}
`;

/** @hime5 msch.plugin-marketplace.test.written-marketplace */
const WrittenMarketplace = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    allowCrossMarketplaceDependenciesOn: Schema.String.pipe(Schema.Array, Schema.optionalKey),
  }),
);

const decodeWrittenMarketplace = Schema.decodeUnknownOption(WrittenMarketplace);

const writtenHeaderFor = Effect.fn("writtenHeaderFor")(function* writtenHeaderFor(
  packageName: string,
  extraFiles: Readonly<Record<string, string>> = {},
) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "package.json": `{ "name": "${packageName}", "private": true, "author": { "name": "owner", "url": "https://example.com" } }\n`,
    ...extraFiles,
  });
  yield* checkPluginMarketplace(root);
  const written = yield* files.readFile(files.join(root, ".claude-plugin/marketplace.json"));
  return pipe(written, Option.flatMap(decodeWrittenMarketplace));
});

/** @hime5 msch.plugin-marketplace.test.writes */
const writesTheMarketplaceFromWorkspaces = Effect.gen(
  function* writesTheMarketplaceFromWorkspaces() {
    const files = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith(REPOSITORY);
    const first = yield* checkPluginMarketplace(root);
    const written = yield* files.readFile(files.join(root, ".claude-plugin/marketplace.json"));
    const second = yield* checkPluginMarketplace(root);

    expect(
      pipe(
        first,
        Arr.map(({ rule }) => rule),
      ),
    ).toStrictEqual(["plugin-marketplace"]);
    expect(Option.getOrNull(written)).toBe(MARKETPLACE);
    expect(second).toStrictEqual([]);
  },
);

/** @hime5 msch.plugin-marketplace.test.asks-owner */
const asksForTheOwner = Effect.gen(function* asksForTheOwner() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "package.json": '{ "name": "example.dev", "private": true }\n',
  });
  const problems = yield* checkPluginMarketplace(root);

  expect(
    pipe(
      problems,
      Arr.map(({ file }) => files.relative(root, file)),
    ),
  ).toStrictEqual(["package.json"]);
});

/** @hime5 msch.plugin-marketplace.test.allows-other-marketplaces */
const allowsTheMarketplacesOfDependencies = Effect.gen(
  function* allowsTheMarketplacesOfDependencies() {
    const files = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      ...REPOSITORY,
      "libs/local/.claude-plugin/plugin.json":
        '{ "name": "local", "dependencies": ["shipped", "zeta@zeta", { "name": "kit", "marketplace": "alpha" }, "own@example-dev"] }\n',
      "libs/shipped/.claude-plugin/plugin.json":
        '{ "name": "shipped", "dependencies": ["more@zeta"] }\n',
    });
    yield* checkPluginMarketplace(root);
    const written = yield* files.readFile(files.join(root, ".claude-plugin/marketplace.json"));

    expect(Option.getOrNull(written)).toBe(
      pipe(
        MARKETPLACE,
        Str.replace(
          '  "plugins": [',
          '  "allowCrossMarketplaceDependenciesOn": [\n    "alpha",\n    "zeta"\n  ],\n  "plugins": [',
        ),
      ),
    );
  },
);

/** @hime5 msch.plugin-marketplace.test.keeps-formatted */
const keepsTheFormatterLayout = Effect.gen(function* keepsTheFormatterLayout() {
  const files = yield* RepositoryFiles;
  const formatted = pipe(
    MARKETPLACE,
    Str.replace(
      '  "plugins": [',
      '  "allowCrossMarketplaceDependenciesOn": ["zeta"],\n  "plugins": [',
    ),
  );
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "libs/local/.claude-plugin/plugin.json": '{ "name": "local", "dependencies": ["more@zeta"] }\n',
    ".claude-plugin/marketplace.json": formatted,
  });
  const problems = yield* checkPluginMarketplace(root);
  const written = yield* files.readFile(files.join(root, ".claude-plugin/marketplace.json"));

  expect(problems).toStrictEqual([]);
  expect(Option.getOrNull(written)).toBe(formatted);
});

/** @hime5 msch.plugin-marketplace.test.derives-name-from-settings */
const derivesTheMarketplaceNameFromSettings = Effect.gen(
  function* derivesTheMarketplaceNameFromSettings() {
    const skills = yield* writtenHeaderFor("skills", {
      ".claude/settings.json": KNOWN_MARKETPLACES_SETTINGS,
      "libs/local/.claude-plugin/plugin.json":
        '{ "name": "local", "dependencies": ["own@owner", "helper@example-dev"] }\n',
    });
    const monorepo = yield* writtenHeaderFor("example.dev", {
      ".claude/settings.json": KNOWN_MARKETPLACES_SETTINGS,
    });
    const fallback = yield* writtenHeaderFor("awesome-effect-ts-libraries", {
      ".claude/settings.json": KNOWN_MARKETPLACES_SETTINGS,
    });

    expect(Option.getOrNull(skills)).toStrictEqual({
      name: "owner",
      allowCrossMarketplaceDependenciesOn: ["example-dev"],
    });
    expect(Option.getOrNull(monorepo)).toStrictEqual({ name: "example-dev" });
    expect(Option.getOrNull(fallback)).toStrictEqual({ name: "awesome-effect-ts-libraries" });
  },
);

layer(fixtureLayer)("the plugin marketplace follows the workspaces", (it) => {
  it.effect("writes the marketplace from the workspaces", () => writesTheMarketplaceFromWorkspaces);

  it.effect("asks for the root author", () => asksForTheOwner);

  it.effect(
    "allows the marketplaces that dependencies name",
    () => allowsTheMarketplacesOfDependencies,
  );

  it.effect("keeps a file that differs only in layout", () => keepsTheFormatterLayout);

  it.effect(
    "derives the marketplace name from settings.json and falls back to package.json",
    () => derivesTheMarketplaceNameFromSettings,
  );
});
