import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkSessionStartPaths } from "./session-start-paths.ts";

const SESSION_START_HOOK = ".claude/hooks/session-start.sh";

const SETTINGS = String.raw`{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/session-start.sh" }] }] } }`;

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
