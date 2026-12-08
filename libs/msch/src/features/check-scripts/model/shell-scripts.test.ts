import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkShellScripts } from "./shell-scripts.ts";

/** @hime5 msch.test.shell-scripts.session-start-hook Path of the SessionStart hook script, the one shell script a repository may keep. */
const SESSION_START_HOOK = ".claude/hooks/session-start.sh";

const settingsWith = (command: string): string =>
  `{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": ${command} }] }] } }`;

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkShellScripts(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.shell-scripts.flags-shell-files Shell files are reported by their extension or shebang, while Node scripts and plain text pass. */
const flagsShellFiles = Effect.gen(function* flagsShellFiles() {
  const findings = yield* findingsFor({
    ".github/scripts/release.sh": "gh release create\n",
    "apps/site/scripts/check.bash": "curl -fsS https://example.com\n",
    "tools/fetch": "#!/usr/bin/env bash\ncurl -fsS https://example.com\n",
    "tools/probe": "#!/bin/sh\nexit 0\n",
    "tools/zprobe": "#!/usr/bin/env -S zsh -eu\nexit 0\n",
    "tools/run.ts": "#!/usr/bin/env node\nconsole.log(1);\n",
    "tools/notes": "fetch the runtime first\n",
  });

  expect(findings).toStrictEqual([
    ".github/scripts/release.sh:1 shell-script",
    "apps/site/scripts/check.bash:1 shell-script",
    "tools/fetch:1 shell-script",
    "tools/probe:1 shell-script",
    "tools/zprobe:1 shell-script",
  ]);
});

/** @hime5 msch.test.shell-scripts.passes-the-session-start-hook-and-vite-hooks The SessionStart hook, Vite+ hooks and PowerShell pass while other Claude hook scripts are reported. */
const passesTheSessionStartHookAndViteHooks = Effect.gen(
  function* passesTheSessionStartHookAndViteHooks() {
    const findings = yield* findingsFor({
      ".claude/settings.json": settingsWith(
        String.raw`"\"$CLAUDE_PROJECT_DIR\"/${SESSION_START_HOOK}"`,
      ),
      [SESSION_START_HOOK]: "#!/bin/bash\nvp install\n",
      ".claude/hooks/gate.sh": "#!/bin/bash\nexit 0\n",
      ".vite-hooks/pre-push": "vp run verify\n",
      "tools/sts2-mcp/vm/host.ps1": "Write-Output 1\n",
    });

    expect(findings).toStrictEqual([".claude/hooks/gate.sh:1 shell-script"]);
  },
);

/** @hime5 msch.test.shell-scripts.passes-vendored-and-generated-files Files marked vendored or generated in .gitattributes are not reported. */
const passesVendoredAndGeneratedFiles = Effect.gen(function* passesVendoredAndGeneratedFiles() {
  const findings = yield* findingsFor({
    ".gitattributes": "tests/fixtures/** linguist-vendored\ngen/** linguist-generated\n",
    "tests/fixtures/upstream/main.sh": "exit 0\n",
    "gen/run.sh": "exit 0\n",
    "tools/check.sh": "exit 0\n",
  });

  expect(findings).toStrictEqual(["tools/check.sh:1 shell-script"]);
});

const PLUGIN_HOOKS = (event: string): string =>
  `{ "hooks": { "${event}": [{ "hooks": [{ "type": "command", "command": "sh", "args": ["\${CLAUDE_PLUGIN_ROOT}/hooks/install-deps.sh", "start.ts"] }] }] } }`;

/** @hime5 msch.test.shell-scripts.passes-a-plugin-session-start-hook Only the install script a plugin runs on SessionStart passes, before its TypeScript can load. */
const passesAPluginSessionStartHook = Effect.gen(function* passesAPluginSessionStartHook() {
  const findings = yield* findingsFor({
    "plugins/style/hooks/hooks.json": PLUGIN_HOOKS("SessionStart"),
    "plugins/style/hooks/install-deps.sh": "#!/bin/sh\nnpm install\n",
    "plugins/guard/hooks/hooks.json": PLUGIN_HOOKS("PreToolUse"),
    "plugins/guard/hooks/install-deps.sh": "#!/bin/sh\nnpm install\n",
    "plugins/other/hooks/install-deps.sh": "#!/bin/sh\nnpm install\n",
  });

  expect(findings).toStrictEqual(["plugins/other/hooks/install-deps.sh:1 shell-script"]);
});

layer(fixtureLayer)("shell scripts are not kept", (it) => {
  it.effect("passes vendored and generated files", () => passesVendoredAndGeneratedFiles);

  it.effect("flags shell files by extension and by shebang", () => flagsShellFiles);

  it.effect(
    "passes the SessionStart hook, Vite+ hooks and PowerShell",
    () => passesTheSessionStartHookAndViteHooks,
  );

  it.effect(
    "passes the script a plugin hook runs before its TypeScript can load",
    () => passesAPluginSessionStartHook,
  );
});
