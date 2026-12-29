import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPluginLayout } from "./plugin-layout.ts";

/** @hime5 msch.test.plugin-layout.long */
const LONG = 501;

/** @hime5 msch.test.plugin-layout.skill */
const SKILL = "---\nname: build\ndescription: Build it.\n---\n\n# build\n";

/** @hime5 msch.test.plugin-layout.base */
const BASE: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
  "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample", "description": "Builds." }\n',
  "plugins/sample/skills/build/SKILL.md": SKILL,
};

const findingsFor = Effect.fn(function* findingsFor(extra: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.plugin-layout.passes-the-base-layout */
const passesTheBaseLayout = Effect.gen(function* passesTheBaseLayout() {
  const found = yield* findingsFor({});

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.plugin-layout.flags-the-manifest */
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

/** @hime5 msch.test.plugin-layout.published */
const PUBLISHED = '{ "name": "sample", "version": "1.0.0" }\n';

/** @hime5 msch.test.plugin-layout.wants-a-version-only-in-a-published-package */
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

/** @hime5 msch.test.plugin-layout.flags-files-the-sync-rejects */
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

/** @hime5 msch.test.plugin-layout.flags-skills-the-sync-rejects */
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

/** @hime5 msch.test.plugin-layout.flags-a-marketplace-that-is-also-a-plugin */
const flagsAMarketplaceThatIsAlsoAPlugin = Effect.gen(
  function* flagsAMarketplaceThatIsAlsoAPlugin() {
    const found = yield* findingsFor({
      ".claude-plugin/marketplace.json": "{}\n",
      ".claude-plugin/plugin.json": '{ "name": "root" }\n',
    });

    expect(found).toStrictEqual([".claude-plugin/plugin.json"]);
  },
);

/** @hime5 msch.test.plugin-layout.flags-what-is-not-a-plugin */
const flagsWhatIsNotAPlugin = Effect.gen(function* flagsWhatIsNotAPlugin() {
  const loose = yield* findingsFor({ "plugins/notes.md": "# notes\n" });
  const library = yield* findingsFor({
    "plugins/tool/package.json": '{ "name": "tool", "private": true }\n',
    "plugins/tool/src/index.ts": "export {};\n",
  });
  const unreadable = yield* findingsFor({
    "plugins/tool/package.json": '{ "name": "tool", "private": true }\n',
    "plugins/tool/.claude-plugin/plugin.json": "{}\n",
    "plugins/tool/skills/build/SKILL.md": SKILL,
  });
  const outsideTheWorkspace = yield* findingsFor({
    "plugins/tool/.claude-plugin/plugin.json": '{ "name": "tool" }\n',
    "plugins/tool/skills/build/SKILL.md": SKILL,
  });
  const nested = yield* findingsFor({
    "plugins/group/tool/.claude-plugin/plugin.json": '{ "name": "tool" }\n',
  });

  expect(loose).toStrictEqual(["plugins/notes.md"]);
  expect(library).toStrictEqual(["plugins/tool/.claude-plugin/plugin.json"]);
  expect(unreadable).toStrictEqual(["plugins/tool/.claude-plugin/plugin.json"]);
  expect(outsideTheWorkspace).toStrictEqual(["plugins/tool/.claude-plugin/plugin.json"]);
  expect(nested).toStrictEqual(["plugins/group/.claude-plugin/plugin.json"]);
});

/** @hime5 msch.test.plugin-layout.tool */
const TOOL = {
  "plugins/tool/package.json": '{ "name": "tool", "private": true }\n',
  "plugins/tool/.claude-plugin/plugin.json": '{ "name": "tool" }\n',
};

/** @hime5 msch.test.plugin-layout.flags-a-plugin-that-loads-nothing */
const flagsAPluginThatLoadsNothing = Effect.gen(function* flagsAPluginThatLoadsNothing() {
  const hollow = yield* findingsFor({ ...TOOL, "plugins/tool/src/index.ts": "export {};\n" });
  const strayText = yield* findingsFor({ ...TOOL, "plugins/tool/skills/notes.md": "# notes\n" });

  expect(hollow).toStrictEqual(["plugins/tool/.claude-plugin/plugin.json"]);
  expect(strayText).toStrictEqual(["plugins/tool/.claude-plugin/plugin.json"]);
});

/** @hime5 msch.test.plugin-layout.passes-every-kind-of-plugin */
const passesEveryKindOfPlugin = Effect.gen(function* passesEveryKindOfPlugin() {
  const hooks = yield* findingsFor({ ...TOOL, "plugins/tool/hooks/hooks.json": "{}\n" });
  const command = yield* findingsFor({ ...TOOL, "plugins/tool/commands/build.md": "Build.\n" });
  const servers = yield* findingsFor({ ...TOOL, "plugins/tool/.mcp.json": "{}\n" });
  const declared = yield* findingsFor({
    ...TOOL,
    "plugins/tool/.claude-plugin/plugin.json": '{ "name": "tool", "mcpServers": {} }\n',
  });
  const experimental = yield* findingsFor({
    ...TOOL,
    "plugins/tool/themes/dark.json": "{}\n",
  });
  const elsewhere = yield* findingsFor({ "libs/tool/plugins/notes.md": "# notes\n" });

  expect([hooks, command, servers, declared, experimental, elsewhere]).toStrictEqual([
    [],
    [],
    [],
    [],
    [],
    [],
  ]);
});

layer(fixtureLayer)("plugins/ holds only agent plugins", (it) => {
  it.effect("flags files and directories that are no plugin", () => flagsWhatIsNotAPlugin);

  it.effect("flags a plugin with nothing to load", () => flagsAPluginThatLoadsNothing);

  it.effect("passes every kind of plugin", () => passesEveryKindOfPlugin);
});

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
