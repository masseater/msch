import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig, Section, Weakening } from "./config-sections.ts";

/**
 * Command prefix that runs a task, used to follow a hook command into the tasks it runs.
 * @hime5 msch.section-weakenings.run-prefix
 */
const RUN_PREFIX = "vp run ";

/** Lists the task a run command names together with the tasks it depends on. */
const tasksRunBy =
  (tasks: Section) =>
  (command: string): readonly string[] => {
    const named = Str.slice(RUN_PREFIX.length)(command);
    const dependsOn = listOf(sectionOf(tasks[named])["dependsOn"]);
    return [named, ...pipe(dependsOn, Arr.filter(Predicate.isString))];
  };

/** Finds the task run command at the end of a wrapped hook command. */
const runCommandOf = (command: string): Option.Option<string> =>
  pipe(
    Str.lastIndexOf(RUN_PREFIX)(command),
    Option.map((index) => Str.slice(index)(command)),
  );

/**
 * Tells whether a hook command runs a command msch puts there, directly, wrapped or through a task
 * that depends on it.
 */
const covers =
  (tasks: Section) =>
  (built: string) =>
  (command: unknown): boolean =>
    Predicate.isString(command) &&
    (Str.endsWith(built)(command) ||
      (Str.startsWith(RUN_PREFIX)(built) &&
        pipe(
          runCommandOf(command),
          Option.exists((run) =>
            Arr.contains(tasksRunBy(tasks)(run), Str.slice(RUN_PREFIX.length)(built)),
          ),
        )));

/** Reports each command msch installs in a git hook that the config's hooks no longer run. */
const hookWeakenings = (config: FinalConfig, expected: Expectations): readonly Weakening[] => {
  const hooks = sectionOf(config.gitHooks);
  const tasks = sectionOf(sectionOf(config.run)["tasks"]);
  return pipe(
    Rec.toEntries(expected.gitHooks),
    Arr.flatMap(([hook, commands]) =>
      pipe(
        commands,
        Arr.filter((built) => !Arr.some(listOf(hooks[hook]), covers(tasks)(built))),
        Arr.map((built): Weakening => ({
          anchor: "gitHooks",
          message: `The ${hook} hook does not run \`${built}\`, which msch puts there. Add commands to a hook or wrap them, but keep the ones repositoryConfig builds.`,
        })),
      ),
    ),
  );
};

/**
 * Reports weakenings in config sections compared by meaning rather than equality.
 * @internal
 */
export const sectionWeakenings = (
  config: FinalConfig,
  expected: Expectations,
): readonly Weakening[] => [...hookWeakenings(config, expected)];
