import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import {
  keyName,
  propertyValue,
  runTasksIn,
  stringsIn,
  TASK_NAMES,
  TEST_TASK_NAMES,
  workspaceConfigOf,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";
import type { FoundString, RunTask } from "#/shared/workspace/index.ts";

/**
 * Rule reported when a workspace's verify task reaches tests, which belong in the test tasks that
 * CI runs.
 * @hime5 msch.tested-verify.rule
 */
const RULE: RuleName = "tested-verify";

/**
 * How many workspace configs are read at once while looking for verify tasks that run tests.
 * @hime5 msch.tested-verify.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * Task names that run tests by definition, so a verify task depending on one of them runs tests.
 * @hime5 msch.tested-verify.test-tasks
 */
const TESTS: ReadonlySet<string> = new Set(TEST_TASK_NAMES);

/**
 * Recognizes a command line that starts Vitest or cargo tests, marking its task as one that runs
 * tests.
 * @hime5 msch.tested-verify.runs-tests
 */
const RUNS_TESTS = /\b(?:vp|cargo) test\b/u;

/**
 * A dependsOn reference from one task to another, kept with where it is written so a problem can
 * point at it.
 */
interface Edge {
  readonly to: string;
  readonly at: FoundString;
}

/** Lists the tasks a task depends on, each with the position of its name in the config. */
const edgesOf = (task: RunTask): readonly Edge[] =>
  pipe(
    Option.toArray(propertyValue("dependsOn")(task.value)),
    Arr.flatMap(stringsIn),
    Arr.map((at) => ({ to: at.text, at })),
  );

/**
 * Tells whether a task runs tests, either by being a test task or by having a command that starts a
 * test runner.
 */
const runsTests = (task: RunTask): boolean =>
  TESTS.has(keyName(task.key)) ||
  pipe(
    propertyValue("command")(task.value),
    Option.getOrElse(() => task.value),
    stringsIn,
    Arr.some(({ text }) => RUNS_TESTS.test(text)),
  );

/** Tells whether following a dependency leads straight into a task that runs tests. */
const testsThrough =
  (byName: ReadonlyMap<string, RunTask>) =>
  (edge: Edge): boolean =>
    TESTS.has(edge.to) ||
    pipe(
      Option.fromUndefinedOr(byName.get(edge.to)),
      Option.exists((target) => runsTests(target)),
    );

/**
 * Walks the dependencies reachable from a task and returns the ones that run tests, visiting each
 * task once.
 */
const edgesFrom =
  (byName: ReadonlyMap<string, RunTask>, seen: ReadonlySet<string>) =>
  (name: string): readonly Edge[] =>
    pipe(
      Option.fromUndefinedOr(byName.get(name)),
      Option.filter(() => !seen.has(name)),
      Option.match({
        onNone: (): readonly Edge[] => [],
        onSome: (task) => {
          const next = new Set([...seen, name]);
          const edges = edgesOf(task);
          const tests = testsThrough(byName);
          return [
            ...pipe(edges, Arr.filter(tests)),
            ...pipe(
              edges,
              Arr.filter((edge) => !tests(edge)),
              Arr.flatMap(({ to }) => edgesFrom(byName, next)(to)),
            ),
          ];
        },
      }),
    );

/** Pairs a task with its key so tasks can be looked up when walking dependencies. */
const named = (task: RunTask): readonly [string, RunTask] => [keyName(task.key), task];

/** Finds every dependency through which the verify task ends up running tests. */
const testedEdges = (tasks: readonly RunTask[]): readonly Edge[] => {
  const byName = new Map(pipe(tasks, Arr.map(named)));
  return edgesFrom(byName, new Set())(TASK_NAMES.verify);
};

/**
 * Reports each place in one workspace's config where verify reaches tests, with advice to move them
 * to the test task.
 */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn(root: string, directory: string) {
  const config = yield* workspaceConfigOf(root, directory);
  return pipe(
    Option.toArray(config),
    Arr.flatMap(({ file, source, program }) =>
      pipe(
        testedEdges(runTasksIn(program)),
        Arr.map(({ to, at }): Problem => ({
          file,
          ...positionOf(source)(at.start),
          rule: RULE,
          message: `The verify task of ${directory} runs tests through ${to}. verify is what the pre-push hook runs, and tests run in CI through the root ci task, which runs the test and cargo-test tasks of every workspace. Move them into this workspace's test or cargo-test task, and take them out of verify.`,
        })),
      ),
    ),
  );
});

/**
 * Checks every workspace so that verify, which the pre-push hook runs, never runs tests that CI
 * already runs.
 * @internal
 */
export const checkTestedVerify = Effect.fn("checkTestedVerify")(function* checkTestedVerify(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => problemsIn(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});
