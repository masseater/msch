import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkCommandEntries } from "./command-entries.ts";

/**
 * Workspace manifest of the fixture, with tools.
 * @hime5 msch.test.command-entries.workspace
 */
const WORKSPACE = "packages:\n  - tools/*\n";

/**
 * Body of a fixture command file.
 * @hime5 msch.test.command-entries.command
 */
const COMMAND = "export {};\n";

/** Writes a Vite config with the given tasks. */
const configWith = (tasks: string): string => `export default { run: { tasks: { ${tasks} } } };\n`;

/** Runs the command entry check on fixture files and lists where it reports. */
const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkCommandEntries(root);
  const locations = pipe(
    problems,
    Arr.map(
      ({ file, line, column, rule }) => `${rule} ${files.relative(root, file)}:${line}:${column}`,
    ),
  );
  return Arr.sort(locations, Str.Order);
});

/**
 * Expects findings for commands that tasks run from outside bin.
 * @hime5 msch.test.command-entries.reports-commands-outside-bin
 */
const reportsCommandsOutsideBin = Effect.gen(function* reportsCommandsOutsideBin() {
  const found = yield* locationsIn({
    "tools/measure/package.json": `{ "name": "measure" }`,
    "tools/measure/src/measure.ts": COMMAND,
    "tools/measure/scripts/render.ts": COMMAND,
    "tools/measure/vite.config.ts": configWith(
      `measure: { command: "node src/measure.ts", cache: false }, render: ["vp build", "node ./scripts/render.ts"]`,
    ),
  });

  expect(found).toStrictEqual([
    "command-outside-bin tools/measure/vite.config.ts:1:114",
    "command-outside-bin tools/measure/vite.config.ts:1:54",
    "scripts-directory tools/measure/scripts:1:1",
  ]);
});

/**
 * Expects no finding for commands in bin and entries the manifest declares.
 * @hime5 msch.test.command-entries.accepts-bin-and-declared-entries
 */
const acceptsBinAndDeclaredEntries = Effect.gen(function* acceptsBinAndDeclaredEntries() {
  const found = yield* locationsIn({
    "tools/measure/package.json": `{ "name": "measure", "main": "src/main.ts", "bin": { "share": "./bin/share.ts" } }`,
    "tools/measure/src/main.ts": COMMAND,
    "tools/measure/bin/measure.ts": COMMAND,
    "tools/measure/bin/share.ts": COMMAND,
    "tools/measure/bin/publish.ts": COMMAND,
    "tools/measure/bin/measure.test.ts": COMMAND,
    "tools/measure/vite.config.ts": configWith(
      `measure: "node bin/measure.ts", start: \`node src/main.ts \${"x"}\``,
    ),
    ".github/workflows/publish.yml": "run: node ../../tools/measure/bin/publish.ts\n",
  });

  expect(found).toStrictEqual([]);
});

/**
 * Expects a finding for a command in bin that no task runs.
 * @hime5 msch.test.command-entries.reports-unrun-commands
 */
const reportsUnrunCommands = Effect.gen(function* reportsUnrunCommands() {
  const found = yield* locationsIn({
    "tools/measure/package.json": `{ "name": "measure" }`,
    "tools/measure/bin/forgotten.ts": COMMAND,
    "tools/measure/vite.config.ts": configWith(`check: "vp check"`),
  });

  expect(found).toStrictEqual(["unrun-command tools/measure/bin/forgotten.ts:1:1"]);
});

/**
 * Expects findings for shared code and scripts kept in bin.
 * @hime5 msch.test.command-entries.reports-code-in-bin
 */
const reportsCodeInBin = Effect.gen(function* reportsCodeInBin() {
  const found = yield* locationsIn({
    "tools/measure/package.json": `{ "name": "measure" }`,
    "tools/measure/bin/measure.ts": COMMAND,
    "tools/measure/bin/lib/shared.ts": COMMAND,
    "tools/measure/bin/helper.sh": COMMAND,
    "tools/measure/bin/lib/shared.test.ts": COMMAND,
    "tools/measure/vite.config.ts": configWith(`measure: "node bin/measure.ts"`),
  });

  expect(found).toStrictEqual([
    "code-in-bin tools/measure/bin/helper.sh:1:1",
    "code-in-bin tools/measure/bin/lib/shared.test.ts:1:1",
    "code-in-bin tools/measure/bin/lib/shared.ts:1:1",
  ]);
});

layer(fixtureLayer)("command entries", (it) => {
  it.effect(
    "reports a task that runs a file outside bin/ and a scripts directory",
    () => reportsCommandsOutsideBin,
  );

  it.effect(
    "accepts commands in bin/, package.json entries and files that a workflow runs",
    () => acceptsBinAndDeclaredEntries,
  );

  it.effect("reports a command in bin/ that nothing runs", () => reportsUnrunCommands);

  it.effect("reports a file in bin/ that is not a command", () => reportsCodeInBin);
});
