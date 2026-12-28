import { TASK_NAMES, TEST_TASK_NAMES } from "@r_masseater/msch-vocabulary";
import { splitAtTask } from "@r_masseater/msch-workspace/command-operands";
import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { runTasksIn } from "@r_masseater/msch-workspace/workspace";
import {
  keyName,
  propertyValue,
  runTasksOf,
  stringsIn,
  workspaceProjects,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type FoundString = ReturnType<typeof stringsIn>[number];
type RunTask = ReturnType<typeof runTasksIn>[number];
type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type Launch = ReturnType<typeof launchesIn>[number];

/** @hime5 msch.tested-verify.rule */
const RULE: RuleName = "tested-verify";

/** @hime5 msch.tested-verify.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.tested-verify.test-tasks */
const TESTS: ReadonlySet<string> = new Set(TEST_TASK_NAMES);

/** @hime5 msch.tested-verify.test-commands */
const TEST_COMMANDS: ReadonlySet<string> = new Set(["vp test", "cargo test", "cargo nextest"]);

/** @hime5 msch.tested-verify.run-command */
const RUN_COMMAND = "vp run";

/** @hime5 msch.tested-verify.package-separator */
const PACKAGE_SEPARATOR = "#";

/** @hime5 msch.tested-verify.tasks */
type Tasks = ReadonlyMap<string, RunTask>;

/** @hime5 msch.tested-verify.no-tasks */
const NO_TASKS: Tasks = new Map();

/** @hime5 msch.tested-verify.workspace */
type Workspace = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file" | "source"> & {
  readonly name: string;
  readonly directory: string;
  readonly tasks: Tasks;
};

/** @hime5 msch.tested-verify.graph */
type Graph = ReadonlyMap<string, Tasks>;

/** @hime5 msch.tested-verify.specifier */
interface Specifier {
  readonly owner: Option.Option<string>;
  readonly task: string;
}

const specifierOf = (text: string): Specifier => {
  const [first, ...rest] = Str.split(text, PACKAGE_SEPARATOR);
  return Option.match(Arr.head(rest), {
    onNone: (): Specifier => ({ owner: Option.none(), task: first }),
    onSome: (task): Specifier => ({ owner: Option.some(first), task }),
  });
};

const namesTests = (text: string): boolean => TESTS.has(specifierOf(text).task);

const startsTests = ({ program, args }: Launch): boolean => {
  const [subcommand = "", ...rest] = args;
  const command = `${program} ${subcommand}`;
  if (command === RUN_COMMAND) {
    return Option.exists(splitAtTask(rest).operand, namesTests);
  }
  return TEST_COMMANDS.has(command);
};

const runsTests = ({ text }: FoundString): boolean => pipe(launchesIn(text), Arr.some(startsTests));

const testCommandsOf = (task: RunTask): readonly FoundString[] =>
  pipe(
    propertyValue("command")(task.value),
    Option.getOrElse(() => task.value),
    stringsIn,
    Arr.filter(runsTests),
  );

const dependenciesOf = (task: RunTask): readonly FoundString[] =>
  pipe(Option.toArray(propertyValue("dependsOn")(task.value)), Arr.flatMap(stringsIn));

const unseen =
  (tasks: Tasks, seen: ReadonlySet<RunTask>) =>
  (name: string): Option.Option<RunTask> =>
    pipe(
      Option.fromUndefinedOr(tasks.get(name)),
      Option.filter((task) => !seen.has(task)),
    );

const reachesTests =
  (graph: Graph, seen: ReadonlySet<RunTask>) =>
  (own: Tasks, { owner, task: name }: Specifier): boolean => {
    if (TESTS.has(name)) {
      return true;
    }
    const tasks = Option.match(owner, {
      onNone: () => own,
      onSome: (found) => graph.get(found) ?? NO_TASKS,
    });
    return pipe(
      unseen(tasks, seen)(name),
      Option.exists((task) => {
        const next = reachesTests(graph, new Set([...seen, task]));
        return (
          Arr.isReadonlyArrayNonEmpty(testCommandsOf(task)) ||
          pipe(
            dependenciesOf(task),
            Arr.some(({ text }) => next(tasks, specifierOf(text))),
          )
        );
      }),
    );
  };

const testedEdgesOf =
  (graph: Graph, own: Tasks, seen: ReadonlySet<RunTask>) =>
  (task: RunTask): readonly FoundString[] => {
    const visited = new Set([...seen, task]);
    const runsTestsItself = (name: string): boolean =>
      TESTS.has(name) ||
      Option.exists(unseen(own, visited)(name), (next) =>
        Arr.isReadonlyArrayNonEmpty(testCommandsOf(next)),
      );
    return pipe(
      dependenciesOf(task),
      Arr.flatMap((edge) => {
        const specifier = specifierOf(edge.text);
        if (Option.isSome(specifier.owner)) {
          return Arr.filter([edge], () => reachesTests(graph, visited)(own, specifier));
        }
        if (runsTestsItself(specifier.task)) {
          return [edge];
        }
        return pipe(
          Option.toArray(unseen(own, visited)(specifier.task)),
          Arr.flatMap(testedEdgesOf(graph, own, visited)),
        );
      }),
    );
  };

const verifyTasksIn = (tasks: Tasks): readonly RunTask[] =>
  Option.toArray(Option.fromUndefinedOr(tasks.get(TASK_NAMES.verify)));

const isSamePlace = (left: FoundString, right: FoundString): boolean => left.start === right.start;

const problemsIn =
  (graph: Graph) =>
  ({ directory, file, source, tasks }: Workspace): readonly Problem[] =>
    pipe(
      verifyTasksIn(tasks),
      Arr.flatMap((verify) => [
        ...testCommandsOf(verify),
        ...testedEdgesOf(graph, tasks, new Set())(verify),
      ]),
      Arr.dedupeWith(isSamePlace),
      Arr.map(({ text, start }): Problem => ({
        file,
        ...positionOf(source)(start),
        rule: RULE,
        message: `The verify task of ${directory} runs tests through ${text}. verify is what the pre-push hook runs, and tests run in CI through the root ci task, which runs the test and cargo-test tasks of every workspace. Move them into this workspace's test or cargo-test task, and take them out of verify.`,
      })),
    );

const named = (task: RunTask): readonly [string, RunTask] => [keyName(task.key), task];

const workspaceIn = Effect.fn(function* workspaceIn(
  root: string,
  { directory, packageName }: WorkspaceProject,
) {
  const found = yield* runTasksOf(root, directory);
  return pipe(
    found,
    Option.map(({ file, source, tasks }): Workspace => ({
      name: Option.getOrElse(packageName, () => directory),
      directory,
      file,
      source,
      tasks: new Map(pipe(tasks, Arr.map(named))),
    })),
  );
});

/** @internal */
export const checkTestedVerify = Effect.fn(function* checkTestedVerify(root: string) {
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(projects, (project) => workspaceIn(root, project), {
    concurrency: READ_CONCURRENCY,
  });
  const workspaces = Arr.getSomes(found);
  const graph: Graph = new Map(
    pipe(
      workspaces,
      Arr.map(({ name, tasks }) => [name, tasks] as const),
    ),
  );
  return pipe(workspaces, Arr.flatMap(problemsIn(graph)));
});
