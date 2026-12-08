import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkUnlockedTasks } from "./unlocked-tasks.ts";

/**
 * pnpm workspace manifest of the fixture, declaring the libs directory as workspaces.
 * @hime5 msch.test.unlocked-tasks.workspace-manifest
 */
const WORKSPACE = "packages:\n  - libs/*\n";

/**
 * Writes a vite.config.ts whose run tasks are the given source text, with an empty LOCKED list in
 * scope.
 */
const configWith = (tasks: string): string =>
  `const LOCKED = [];\nexport default { run: { tasks: { ${tasks} } } };\n`;

/**
 * Fixture files of one libs workspace: its package.json and a vite.config.ts with the given tasks.
 */
const workspace = (name: string, tasks: string): Readonly<Record<string, string>> => ({
  [`libs/${name}/package.json`]: `{ "name": "${name}" }`,
  [`libs/${name}/vite.config.ts`]: configWith(tasks),
});

/**
 * Runs the unlocked task check over a fixture repository and returns sorted "rule file:line:column"
 * strings.
 */
const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkUnlockedTasks(root);
  const locations = pipe(
    problems,
    Arr.map(
      ({ file, line, column, rule }) => `${rule} ${files.relative(root, file)}:${line}:${column}`,
    ),
  );
  return Arr.sort(locations, Str.Order);
});

/**
 * Checks that test and build tasks as plain strings, objects, command chains or literal cache
 * inputs are each reported.
 * @hime5 msch.test.unlocked-tasks.reports-hand-written-inputs
 */
const reportsHandWrittenInputs = Effect.gen(function* reportsHandWrittenInputs() {
  const found = yield* locationsIn({
    ...workspace("plain", `test: "vp test run"`),
    ...workspace("object", `build: { command: "vp pack", dependsOn: ["native"] }`),
    ...workspace("chain", `build: "vp build && node bin/headers.ts"`),
    ...workspace(
      "literal",
      `test: { command: "vp test run", cache: { input: [{ auto: true }, "!dist/**"] } }`,
    ),
  });

  expect(found).toStrictEqual([
    "unlocked-task libs/chain/vite.config.ts:2:34",
    "unlocked-task libs/literal/vite.config.ts:2:34",
    "unlocked-task libs/object/vite.config.ts:2:34",
    "unlocked-task libs/plain/vite.config.ts:2:34",
  ]);
});

/**
 * Checks that tasks with derived inputs, uncached tasks, unrelated tasks and spread task records
 * raise nothing.
 * @hime5 msch.test.unlocked-tasks.accepts-locked-uncached-and-other-tasks
 */
const acceptsLockedUncachedAndOtherTasks = Effect.gen(
  function* acceptsLockedUncachedAndOtherTasks() {
    const found = yield* locationsIn({
      ...workspace("locked", `test: { command: "vp test run", cache: { input: [...LOCKED] } }`),
      ...workspace("uncached", `live: { command: "vp test run live.test", cache: false }`),
      ...workspace("other", `native: "node bin/build-native.ts", verify: { command: [] }`),
      ...workspace("spread", `...tasks`),
    });

    expect(found).toStrictEqual([]);
  },
);

layer(fixtureLayer)("unlocked tasks", (it) => {
  it.effect(
    "reports a test or build task whose inputs are written by hand",
    () => reportsHandWrittenInputs,
  );

  it.effect(
    "accepts tasks with derived inputs, uncached tasks and tasks that load no dependencies",
    () => acceptsLockedUncachedAndOtherTasks,
  );
});
