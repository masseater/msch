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

/** @hime5 msch.tested-verify.rule Rule reported when a workspace's verify task reaches tests, which belong in the test tasks that CI runs. */
const RULE: RuleName = "tested-verify";

/** @hime5 msch.tested-verify.read-concurrency How many workspace configs are read at once while looking for verify tasks that run tests. */
const READ_CONCURRENCY = 8;

/** @hime5 msch.tested-verify.test-tasks Task names that run tests by definition, so a verify task depending on one of them runs tests. */
const TESTS: ReadonlySet<string> = new Set(TEST_TASK_NAMES);

/** @hime5 msch.tested-verify.runs-tests Recognizes a command line that starts Vitest or cargo tests, marking its task as one that runs tests. */
const RUNS_TESTS = /\b(?:vp|cargo) test\b/u;

interface Edge {
  readonly to: string;
  readonly at: FoundString;
}

const edgesOf = (task: RunTask): readonly Edge[] =>
  pipe(
    Option.toArray(propertyValue("dependsOn")(task.value)),
    Arr.flatMap(stringsIn),
    Arr.map((at) => ({ to: at.text, at })),
  );

const runsTests = (task: RunTask): boolean =>
  TESTS.has(keyName(task.key)) ||
  pipe(
    propertyValue("command")(task.value),
    Option.getOrElse(() => task.value),
    stringsIn,
    Arr.some(({ text }) => RUNS_TESTS.test(text)),
  );

const testsThrough =
  (byName: ReadonlyMap<string, RunTask>) =>
  (edge: Edge): boolean =>
    TESTS.has(edge.to) ||
    pipe(
      Option.fromUndefinedOr(byName.get(edge.to)),
      Option.exists((target) => runsTests(target)),
    );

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

const named = (task: RunTask): readonly [string, RunTask] => [keyName(task.key), task];

const testedEdges = (tasks: readonly RunTask[]): readonly Edge[] => {
  const byName = new Map(pipe(tasks, Arr.map(named)));
  return edgesFrom(byName, new Set())(TASK_NAMES.verify);
};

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

/** @internal */
export const checkTestedVerify = Effect.fn("checkTestedVerify")(function* checkTestedVerify(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => problemsIn(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});
