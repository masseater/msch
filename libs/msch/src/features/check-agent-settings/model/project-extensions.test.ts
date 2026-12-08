import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkProjectExtensions } from "./project-extensions.ts";

/**
 * Project settings file of Claude Code.
 * @hime5 msch.test.project-extensions.settings
 */
const SETTINGS = ".claude/settings.json";

/** Writes a value as JSON text. */
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/**
 * Session start hook that runs a setup script, which projects may keep.
 * @hime5 msch.test.project-extensions.setup
 */
const SETUP = {
  hooks: [{ type: "command", command: "$CLAUDE_PROJECT_DIR/.claude/hooks/setup.sh" }],
};

/**
 * Hook that gates actions, which belongs in a plugin.
 * @hime5 msch.test.project-extensions.gate
 */
const GATE = { hooks: [{ type: "command", command: "node gate.ts" }] };

/** Runs the project extension check on fixture files and lists the findings. */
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

/**
 * Expects no finding for enabled plugins and a setup hook.
 * @hime5 msch.test.project-extensions.passes-settings-and-setup
 */
const passesSettingsAndSetup = Effect.gen(function* passesSettingsAndSetup() {
  const found = yield* findingsFor({
    [SETTINGS]: yield* encode({
      enabledPlugins: { "gate@tools": true },
      hooks: { SessionStart: [SETUP] },
    }),
    ".claude/hooks/setup.sh": "#!/bin/sh\n",
    ".agents/skills/build/SKILL.md": "---\nname: build\n---\n",
  });

  expect(found).toStrictEqual([]);
});

/**
 * Expects a finding for each hook event other than session start.
 * @hime5 msch.test.project-extensions.flags-hooks-other-than-session-start
 */
const flagsHooksOtherThanSessionStart = Effect.gen(function* flagsHooksOtherThanSessionStart() {
  const found = yield* findingsFor({
    [SETTINGS]: `{\n  "hooks": {\n    "SessionStart": [],\n    "PreToolUse": [],\n    "Stop": []\n  }\n}\n`,
  });

  expect(found).toStrictEqual([
    `project-claude-extensions ${SETTINGS}:4`,
    `project-claude-extensions ${SETTINGS}:5`,
  ]);
});

/**
 * Expects a finding for skills, agents, commands, rules and styles kept in the project.
 * @hime5 msch.test.project-extensions.flags-extension-files
 */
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

/**
 * Expects a broken settings file to be left to other checks.
 * @hime5 msch.test.project-extensions.passes-an-unreadable-settings-file
 */
const passesAnUnreadableSettingsFile = Effect.gen(function* passesAnUnreadableSettingsFile() {
  const found = yield* findingsFor({ [SETTINGS]: yield* encode({ hooks: { Stop: [GATE] } }) });
  const broken = yield* findingsFor({ [SETTINGS]: "{" });

  expect([found, broken]).toStrictEqual([[`project-claude-extensions ${SETTINGS}:1`], []]);
});

layer(fixtureLayer)("Claude Code extensions live in plugins, not in the project", (it) => {
  it.effect(
    "passes settings, the SessionStart setup and skills outside .claude",
    () => passesSettingsAndSetup,
  );

  it.effect(
    "flags every hook event but SessionStart in the project settings",
    () => flagsHooksOtherThanSessionStart,
  );

  it.effect(
    "flags skills, agents, commands, rules and output styles in .claude",
    () => flagsExtensionFiles,
  );

  it.effect(
    "reads hooks from compact settings and skips settings that do not parse",
    () => passesAnUnreadableSettingsFile,
  );
});
