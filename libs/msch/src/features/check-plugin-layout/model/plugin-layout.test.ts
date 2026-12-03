import { layer } from "@effect/vitest";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkPluginLayout } from "./plugin-layout.ts";

const LONG = 501;
const SKILL = "---\nname: build\ndescription: Build it.\n---\n\n# build\n";

const BASE: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
  "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample", "description": "Builds." }\n',
  "plugins/sample/skills/build/SKILL.md": SKILL,
};

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  extra: Readonly<Record<string, string>>,
) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ ...BASE, ...extra });
  const problems = yield* checkPluginLayout(root);
  return Arr.sort(
    pipe(
      problems,
      Arr.map(({ file }) => files.relative(root, file)),
      Arr.dedupe,
    ),
    Str.Order,
  );
});

const passesTheBaseLayout = Effect.gen(function* passesTheBaseLayout() {
  const found = yield* findingsFor({});

  expect(found).toStrictEqual([]);
});

const flagsTheManifest = Effect.gen(function* flagsTheManifest() {
  const versioned = yield* findingsFor({
    "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample", "version": "1.0.0" }\n',
  });
  const misnamed = yield* findingsFor({
    "plugins/sample/.claude-plugin/plugin.json": '{ "name": "Sample" }\n',
  });
  const wordy = yield* findingsFor({
    "plugins/sample/.claude-plugin/plugin.json": `{ "name": "sample", "description": "${Str.repeat(LONG)("a")}" }\n`,
  });
  const nested = yield* findingsFor({
    "plugins/sample/skills/build/.claude-plugin/plugin.json": '{ "name": "inner" }\n',
  });

  expect(versioned).toStrictEqual(["plugins/sample/.claude-plugin/plugin.json"]);
  expect(misnamed).toStrictEqual(["plugins/sample/.claude-plugin/plugin.json"]);
  expect(wordy).toStrictEqual(["plugins/sample/.claude-plugin/plugin.json"]);
  expect(nested).toStrictEqual(["plugins/sample/skills/build/.claude-plugin/plugin.json"]);
});

const PUBLISHED = '{ "name": "sample", "version": "1.0.0" }\n';

const wantsAVersionOnlyInAPublishedPackage = Effect.gen(
  function* wantsAVersionOnlyInAPublishedPackage() {
    const versioned = yield* findingsFor({
      "plugins/sample/package.json": PUBLISHED,
      "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample", "version": "1.0.0" }\n',
    });
    const unversioned = yield* findingsFor({ "plugins/sample/package.json": PUBLISHED });
    const stale = yield* findingsFor({
      "plugins/sample/package.json": PUBLISHED,
      "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample", "version": "0.9.0" }\n',
    });

    expect(versioned).toStrictEqual([]);
    expect(stale).toStrictEqual(["plugins/sample/.claude-plugin/plugin.json"]);
    expect(unversioned).toStrictEqual(["plugins/sample/.claude-plugin/plugin.json"]);
  },
);

const flagsFilesTheSyncRejects = Effect.gen(function* flagsFilesTheSyncRejects() {
  const found = yield* findingsFor({
    "plugins/sample/bin/tool.sh": "echo\n",
    "plugins/sample/skills/build/はなし.md": "# はなし\n",
    "plugins/sample/skills/build/assets.zip": "zip\n",
  });

  expect(found).toStrictEqual([
    "plugins/sample/bin/tool.sh",
    "plugins/sample/skills/build/assets.zip",
    "plugins/sample/skills/build/はなし.md",
  ]);
});

const flagsSkillsTheSyncRejects = Effect.gen(function* flagsSkillsTheSyncRejects() {
  const tagged = yield* findingsFor({
    "plugins/sample/skills/build/SKILL.md":
      "---\nname: build\ndescription: Use <when> it runs.\n---\n\n# build\n",
  });
  const duplicated = yield* findingsFor({
    "plugins/sample/skills/build/references/SKILL.md": SKILL,
  });

  expect(tagged).toStrictEqual(["plugins/sample/skills/build/SKILL.md"]);
  expect(duplicated).toStrictEqual([
    "plugins/sample/skills/build/SKILL.md",
    "plugins/sample/skills/build/references/SKILL.md",
  ]);
});

const flagsAMarketplaceThatIsAlsoAPlugin = Effect.gen(
  function* flagsAMarketplaceThatIsAlsoAPlugin() {
    const found = yield* findingsFor({
      ".claude-plugin/marketplace.json": "{}\n",
      ".claude-plugin/plugin.json": '{ "name": "root" }\n',
    });

    expect(found).toStrictEqual([".claude-plugin/plugin.json"]);
  },
);

layer(fixtureLayer)("a plugin follows the layout claude.ai syncs", (it) => {
  it.effect("passes the base layout", () => passesTheBaseLayout);

  it.effect("flags a manifest that breaks the format", () => flagsTheManifest);

  it.effect(
    "wants a version only in a package published to npm",
    () => wantsAVersionOnlyInAPublishedPackage,
  );

  it.effect("flags files the sync rejects", () => flagsFilesTheSyncRejects);

  it.effect("flags skills the sync rejects", () => flagsSkillsTheSyncRejects);

  it.effect("flags a marketplace that is also a plugin", () => flagsAMarketplaceThatIsAlsoAPlugin);
});
