import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkProjectExtensions } from "./project-extensions.ts";

/** @hime5 msch.test.project-extensions.settings */
const SETTINGS = ".claude/settings.json";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.test.project-extensions.gate */
const GATE = { hooks: [{ type: "command", command: "node gate.ts" }] };

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ "package.json": "{}\n", ...files });
  const problems = yield* checkProjectExtensions(root);
  return Arr.sort(
    pipe(
      problems,
      Arr.map(({ file, line, rule }) => `${rule} ${repositoryFiles.relative(root, file)}:${line}`),
    ),
    Str.Order,
  );
});

/** @hime5 msch.test.project-extensions.passes-settings */
const passesSettings = Effect.gen(function* passesSettings() {
  const found = yield* findingsFor({
    [SETTINGS]: yield* encode({ enabledPlugins: { "gate@tools": true } }),
    ".agents/skills/build/SKILL.md": "---\nname: build\n---\n",
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.project-extensions.flags-every-hook */
const flagsEveryHook = Effect.gen(function* flagsEveryHook() {
  const found = yield* findingsFor({
    [SETTINGS]: `{\n  "hooks": {\n    "SessionStart": [],\n    "PreToolUse": [],\n    "Stop": []\n  }\n}\n`,
  });

  expect(found).toStrictEqual([
    `project-claude-extensions ${SETTINGS}:3`,
    `project-claude-extensions ${SETTINGS}:4`,
    `project-claude-extensions ${SETTINGS}:5`,
  ]);
});

/** @hime5 msch.test.project-extensions.flags-extension-files */
const flagsExtensionFiles = Effect.gen(function* flagsExtensionFiles() {
  const found = yield* findingsFor({
    ".claude/skills/build/SKILL.md": "---\nname: build\n---\n",
    ".claude/agents/reviewer.md": "# reviewer\n",
    ".claude/commands/ship.md": "# ship\n",
    ".claude/rules/principles/lib.md": "# lib\n",
    ".claude/output-styles/terse.md": "# terse\n",
  });

  expect(found).toStrictEqual([
    "project-claude-extensions .claude/agents/reviewer.md:1",
    "project-claude-extensions .claude/commands/ship.md:1",
    "project-claude-extensions .claude/output-styles/terse.md:1",
    "project-claude-extensions .claude/rules/principles/lib.md:1",
    "project-claude-extensions .claude/skills/build/SKILL.md:1",
  ]);
});

/** @hime5 msch.test.project-extensions.passes-an-unreadable-settings-file */
const passesAnUnreadableSettingsFile = Effect.gen(function* passesAnUnreadableSettingsFile() {
  const found = yield* findingsFor({ [SETTINGS]: yield* encode({ hooks: { Stop: [GATE] } }) });
  const broken = yield* findingsFor({ [SETTINGS]: "{" });

  expect([found, broken]).toStrictEqual([[`project-claude-extensions ${SETTINGS}:1`], []]);
});

layer(fixtureLayer)("Claude Code extensions live in plugins, not in the project", (it) => {
  it.effect("passes settings and skills outside .claude", () => passesSettings);

  it.effect("flags every hook event in the project settings", () => flagsEveryHook);

  it.effect(
    "flags skills, agents, commands, rules and output styles in .claude",
    () => flagsExtensionFiles,
  );

  it.effect(
    "reads hooks from compact settings and skips settings that do not parse",
    () => passesAnUnreadableSettingsFile,
  );
});
