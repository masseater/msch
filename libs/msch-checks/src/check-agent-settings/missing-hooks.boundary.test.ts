import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkMissingHooks } from "./missing-hooks.ts";

/** @hime5 msch.test.missing-hooks.project */
const PROJECT = "CLAUDE_PROJECT_DIR";

/** @hime5 msch.test.missing-hooks.plugin */
const PLUGIN = "CLAUDE_PLUGIN_ROOT";

const hooksWith = (lines: readonly string[]): string =>
  `{\n  "hooks": {\n    "Stop": [\n      {\n        "hooks": [\n${Arr.join(lines, ",\n")}\n        ]\n      }\n    ]\n  }\n}\n`;

const nodeHook = (argument: string): string =>
  `          { "type": "command", "command": "node", "args": ["${argument}"] }`;

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkMissingHooks(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.missing-hooks.flags-hooks-that-run-missing-files */
const flagsHooksThatRunMissingFiles = Effect.gen(function* flagsHooksThatRunMissingFiles() {
  const findings = yield* findingsFor({
    ".claude/settings.json": hooksWith([
      nodeHook(`\${${PROJECT}}/.claude/hooks/stop-gate.ts`),
      nodeHook(`\${${PROJECT}}/.claude/hooks/removed.ts`),
      String.raw`          { "type": "command", "command": "\"$${PROJECT}\"/.claude/hooks/gone.sh" }`,
    ]),
    ".claude/hooks/stop-gate.ts": "export {};\n",
    "plugins/translate/hooks/hooks.json": hooksWith([
      nodeHook(`\${${PLUGIN}}/hooks/session-start.ts`),
      nodeHook(`\${${PLUGIN}}/hooks/renamed.ts`),
    ]),
    "plugins/translate/hooks/session-start.ts": "export {};\n",
  });

  expect(findings).toStrictEqual([
    ".claude/settings.json:7 missing-hook",
    ".claude/settings.json:8 missing-hook",
    "plugins/translate/hooks/hooks.json:7 missing-hook",
  ]);
});

/** @hime5 msch.test.missing-hooks.passes-optional-files-and-other-settings */
const passesOptionalFilesAndOtherSettings = Effect.gen(
  function* passesOptionalFilesAndOtherSettings() {
    const findings = yield* findingsFor({
      ".claude/settings.json": hooksWith([
        `          { "type": "command", "command": "node", "args": ["--env-file-if-exists=\${${PROJECT}}/.env", "\${${PROJECT}}/.claude/hooks/post-edit.ts"] }`,
      ]),
      ".claude/hooks/post-edit.ts": "export {};\n",
      "docs/settings.json": hooksWith([nodeHook(`\${${PROJECT}}/.claude/hooks/removed.ts`)]),
      ".gitignore": "dist\n",
      "plugins/built/hooks/hooks.json": hooksWith([nodeHook(`\${${PLUGIN}}/dist/main.mjs`)]),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 msch.test.missing-hooks.flags-quoted-prefixed-and-nested */
const flagsQuotedPrefixedAndNestedShellHooks = Effect.gen(
  function* flagsQuotedPrefixedAndNestedShellHooks() {
    const findings = yield* findingsFor({
      ".claude/settings.json": hooksWith([
        String.raw`          { "type": "command", "command": "\"$${PROJECT}/.claude/hooks/quoted-missing.sh\"" }`,
        nodeHook(`--config=\${${PROJECT}}/.claude/hooks/missing-config.json`),
        String.raw`          { "type": "command", "command": "sh -c \"$${PROJECT}/.claude/hooks/stop-gate.ts && $${PROJECT}/.claude/hooks/nested-missing.ts\"" }`,
        String.raw`          { "type": "command", "command": "env -u FOO -C /tmp sh -ce \"$${PROJECT}/.claude/hooks/env-nested-missing.ts\"" }`,
        String.raw`          { "type": "command", "command": "env -S \"sh -c '$${PROJECT}/.claude/hooks/stop-gate.ts'\"" }`,
        String.raw`          { "type": "command", "command": "env -S 'echo ok' \"$${PROJECT}\"/.claude/hooks/split-trailing-missing.sh" }`,
        String.raw`          { "type": "command", "command": "eval '\"$${PROJECT}\"/.claude/hooks/eval-missing.sh'" }`,
        String.raw`          { "type": "command", "command": "dash -c '\"$${PROJECT}\"/.claude/hooks/dash-missing.sh'" }`,
        String.raw`          { "type": "command", "command": "sh -o errexit -c '\"$${PROJECT}\"/.claude/hooks/opt-missing.sh'" }`,
        String.raw`          { "type": "command", "command": "bash -euo pipefail -c '\"$${PROJECT}\"/.claude/hooks/euo-missing.sh'" }`,
        String.raw`          { "type": "command", "command": "ksh -c '\"$${PROJECT}\"/.claude/hooks/ksh-missing.sh'" }`,
        String.raw`          { "type": "command", "command": "env -S 'sh -c' \"$${PROJECT}\"/.claude/hooks/env-split-once-missing.sh" }`,
        String.raw`          { "type": "command", "command": "sh <<EOF\nnode \"$${PROJECT}/.claude/hooks/heredoc-missing.js\"\nEOF" }`,
        String.raw`          { "type": "command", "command": "sh -c \"sh -c '$${PROJECT}/.claude/hooks/double-single-missing.sh'\"" }`,
        String.raw`          { "type": "command", "command": "sh -c \"echo '\\$${PROJECT}/.claude/hooks/escaped-literal.sh'\"" }`,
      ]),
      ".claude/hooks/stop-gate.ts": "export {};\n",
    });

    expect(findings).toStrictEqual([
      ".claude/settings.json:6 missing-hook",
      ".claude/settings.json:7 missing-hook",
      ".claude/settings.json:8 missing-hook",
      ".claude/settings.json:9 missing-hook",
      ".claude/settings.json:11 missing-hook",
      ".claude/settings.json:12 missing-hook",
      ".claude/settings.json:13 missing-hook",
      ".claude/settings.json:14 missing-hook",
      ".claude/settings.json:15 missing-hook",
      ".claude/settings.json:16 missing-hook",
      ".claude/settings.json:17 missing-hook",
      ".claude/settings.json:18 missing-hook",
      ".claude/settings.json:19 missing-hook",
    ]);
  },
);

/** @hime5 msch.test.missing-hooks.flags-crlf-heredoc-hooks */
const flagsCrlfHeredocHooksWithoutTrailingCr = Effect.gen(
  function* flagsCrlfHeredocHooksWithoutTrailingCr() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "scripts/present.sh": "#!/bin/sh\n",
      ".claude/settings.json": hooksWith([
        `          { "type": "command", "command": "sh <<EOF\\r\\n\\"$${PROJECT}\\"/scripts/present.sh\\r\\nEOF\\r\\n" }`,
        `          { "type": "command", "command": "sh <<EOF\\r\\n\\"$${PROJECT}\\"/scripts/missing.sh\\r\\nEOF\\r\\n" }`,
      ]),
    });
    const problems = yield* checkMissingHooks(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.map((problem) => ({
          at: `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
          hasCr: Str.includes("\r")(problem.message),
          hasPath: Str.includes("scripts/missing.sh")(problem.message),
        })),
      ),
    ).toStrictEqual([
      {
        at: ".claude/settings.json:7 missing-hook",
        hasCr: false,
        hasPath: true,
      },
    ]);
  },
);

layer(fixtureLayer)("hooks run files that exist", (it) => {
  it.effect(
    "flags project and plugin hooks that run a missing file",
    () => flagsHooksThatRunMissingFiles,
  );

  it.effect(
    "passes optional env files, ignored build outputs and files that are not hook settings",
    () => passesOptionalFilesAndOtherSettings,
  );

  it.effect(
    "flags missing paths inside fully double-quoted words, flag prefixes and nested sh -c scripts",
    () => flagsQuotedPrefixedAndNestedShellHooks,
  );

  it.effect(
    "handles CRLF heredoc hook scripts without trailing carriage return",
    () => flagsCrlfHeredocHooksWithoutTrailingCr,
  );
});
