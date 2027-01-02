import { TASK_NAMES } from "@r_masseater/msch-vocabulary";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import {
  elementsOf,
  literalOf,
  propertyValue,
  runTasksOf,
  keyName,
  stringsIn,
  workspaceProjects,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";

type Section = ReturnType<typeof sectionOf>;

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.idle-verify.rule */
const RULE: RuleName = "idle-verify";

/** @hime5 msch.idle-verify.task-separator */
const TASK_SEPARATOR = "#";

/** @hime5 msch.idle-verify.read-concurrency */
const READ_CONCURRENCY = 16;

const isWorkspaceTask = Str.includes(TASK_SEPARATOR);

const dependsOnOf = (tasks: Section, name: string): readonly string[] =>
  pipe(listOf(sectionOf(tasks[name])["dependsOn"]), Arr.filter(Predicate.isString));

const reachedFrom = (
  tasks: Section,
  name: string,
  seen: ReadonlySet<string>,
): ReadonlySet<string> => {
  if (seen.has(name)) {
    return seen;
  }
  const started: ReadonlySet<string> = new Set([...seen, name]);
  return Arr.reduce(dependsOnOf(tasks, name), started, (found, next) =>
    reachedFrom(tasks, next, found),
  );
};

const waitedByRoot = (run: unknown): ReadonlySet<string> => {
  const tasks = sectionOf(sectionOf(run)["tasks"]);
  const reached = reachedFrom(tasks, TASK_NAMES.verify, new Set());
  return new Set(pipe(Arr.fromIterable(reached), Arr.filter(isWorkspaceTask)));
};

const runsNothing = (verify: unknown): boolean =>
  pipe(
    propertyValue("command")(verify),
    Option.flatMap(literalOf),
    Option.exists((command) => Arr.isArray(command) && Arr.isReadonlyArrayEmpty(command)),
  );

const taskOf =
  (packageName: string) =>
  (entry: string): string => {
    if (isWorkspaceTask(entry)) {
      return entry;
    }
    return `${packageName}${TASK_SEPARATOR}${entry}`;
  };

const entriesOf = (verify: unknown): ReturnType<typeof stringsIn> =>
  pipe(
    Option.toArray(propertyValue("dependsOn")(verify)),
    Arr.filter((list) => Option.isSome(literalOf(list))),
    Arr.flatMap(elementsOf),
    Arr.filter((entry) => Option.exists(literalOf(entry), Predicate.isString)),
    Arr.flatMap(stringsIn),
  );

/** @internal */
export const idleVerifyEntries = Effect.fn(function* idleVerifyEntries(
  root: string,
  { run }: Pick<UserConfig, "run">,
) {
  const waited = waitedByRoot(run);
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(
    projects,
    ({ directory, packageName }) =>
      runTasksOf(root, directory).pipe(
        Effect.map((config) => ({ directory, config: Option.all([config, packageName]) })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    found,
    Arr.flatMap(({ directory, config }) =>
      pipe(
        Option.toArray(config),
        Arr.flatMap(([{ file, source, tasks }, packageName]): readonly Problem[] => {
          const problemAt = problemAtIndex(RULE)(file, source);
          const waitsFor = taskOf(packageName);
          return pipe(
            tasks,
            Arr.filter(
              ({ key, value }) => keyName(key) === TASK_NAMES.verify && runsNothing(value),
            ),
            Arr.flatMap(({ value }) => entriesOf(value)),
            Arr.filter(({ text }) => waited.has(waitsFor(text))),
            Arr.map(({ text, start }) =>
              problemAt(
                start,
                `The verify task of ${directory} waits for ${text}, which the verify task msch builds for the repository already waits for, so this entry runs nothing more. Remove it, and the whole verify task when it waits for nothing else.`,
              ),
            ),
          );
        }),
      ),
    ),
  );
});
