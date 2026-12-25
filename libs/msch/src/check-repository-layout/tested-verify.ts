import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { positionOf } from "#/text-position.ts";
import {
  keyName,
  propertyValue,
  runTasksIn,
  stringsIn,
  TASK_NAMES,
  TEST_TASK_NAMES,
  workspaceConfigOf,
  workspaceDirectories,
} from "#/workspace/index.ts";
import type { FoundString, RunTask } from "#/workspace/index.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.tested-verify.rule */
const RULE: RuleName = "tested-verify";

/** @hime5 msch.tested-verify.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.tested-verify.test-tasks */
const TESTS: ReadonlySet<string> = new Set(TEST_TASK_NAMES);

/** @hime5 msch.tested-verify.test-commands */
const TEST_COMMANDS = new Set(["vp test", "cargo test", "cargo nextest"]);

/** @hime5 msch.tested-verify.whitespace */
const WHITESPACE = /\s+/u;

/** @hime5 msch.tested-verify.edge */
interface Edge {
  readonly to: string;
  readonly at: FoundString;
}

/** @hime5 msch.tested-verify.step */
const STEP = 1;

const commandRunsTests = (text: string): boolean => {
  const tokens = Str.split(Str.trim(text), WHITESPACE);
  return pipe(
    Arr.zip(tokens, Arr.drop(STEP)(tokens)),
    Arr.some(([runner, subcommand]) => TEST_COMMANDS.has(`${runner} ${subcommand}`)),
  );
};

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
    Arr.some(({ text }) => commandRunsTests(text)),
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

const problemsIn = Effect.fn(function* problemsIn(root: string, directory: string) {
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
export const checkTestedVerify = Effect.fn(function* checkTestedVerify(root: string) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => problemsIn(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});
