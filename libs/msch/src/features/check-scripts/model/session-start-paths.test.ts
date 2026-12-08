import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSessionStartPaths } from "./session-start-paths.ts";

/**
 * Path of the script that the fixture's SessionStart hook runs.
 * @hime5 msch.test.session-start-paths.session-start-hook
 */
const SESSION_START_HOOK = ".claude/hooks/session-start.sh";

/**
 * Claude Code settings that register the script as a SessionStart hook.
 * @hime5 msch.test.session-start-paths.settings
 */
const SETTINGS = String.raw`{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/session-start.sh" }] }] } }`;

/**
 * Builds a git repository from the given files, runs the SessionStart path check and lists each
 * finding with line and column.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkSessionStartPaths(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)}:${String(problem.column)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that a hook script reading a repository file that no longer exists is reported at that
 * path, while existing and home paths pass.
 * @hime5 msch.test.session-start-paths.flags-moved-paths
 */
const flagsMovedPaths = Effect.gen(function* flagsMovedPaths() {
  const findings = yield* findingsFor({
    ".claude/settings.json": SETTINGS,
    [SESSION_START_HOOK]: Arr.join(
      [
        "#!/bin/bash",
        "mapfile -t packages <.github/actions/setup/linux-packages.txt",
        "otelcol --config $CLAUDE_PROJECT_DIR/.github/linux-packages.txt",
        'mkdir -p "$HOME/.claude/otel/x"',
        "",
      ],
      "\n",
    ),
    ".github/linux-packages.txt": "jq\n",
  });

  expect(findings).toStrictEqual([`${SESSION_START_HOOK}:2:22 session-start-path`]);
});

/**
 * Checks that a missing path in a script that no SessionStart hook runs is not reported.
 * @hime5 msch.test.session-start-paths.passes-scripts-no-hook-runs
 */
const passesScriptsNoHookRuns = Effect.gen(function* passesScriptsNoHookRuns() {
  const findings = yield* findingsFor({
    "tools/setup.sh": "cat .github/gone.txt\n",
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("SessionStart hooks name paths that exist", (it) => {
  it.effect("flags a repository path that is gone", () => flagsMovedPaths);

  it.effect("passes scripts that no SessionStart hook runs", () => passesScriptsNoHookRuns);
});
