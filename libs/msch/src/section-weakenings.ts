import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig, Section, Weakening } from "./config-sections.ts";
import { VERIFY_ENTRY } from "./repository-tasks.ts";

/** @hime5 msch.section-weakenings.run-prefix */
const RUN_PREFIX = "vp run ";

/** @hime5 msch.section-weakenings.entry-prefixes */
const ENTRY_PREFIXES = [RUN_PREFIX, VERIFY_ENTRY] as const;

const tasksRunBy =
  (tasks: Section) =>
  (prefix: string) =>
  (command: string): readonly string[] => {
    const named = Str.slice(prefix.length)(command);
    const dependsOn = listOf(sectionOf(tasks[named])["dependsOn"]);
    return [named, ...pipe(dependsOn, Arr.filter(Predicate.isString))];
  };

const entryCommandOf =
  (prefix: string) =>
  (command: string): Option.Option<string> =>
    pipe(
      Str.lastIndexOf(prefix)(command),
      Option.map((index) => Str.slice(index)(command)),
    );

const coversByEntry =
  (tasks: Section) =>
  (built: string) =>
  (command: string) =>
  (prefix: string): boolean =>
    Str.startsWith(prefix)(built) &&
    pipe(
      entryCommandOf(prefix)(command),
      Option.exists((run) =>
        Arr.contains(tasksRunBy(tasks)(prefix)(run), Str.slice(prefix.length)(built)),
      ),
    );

const covers =
  (tasks: Section) =>
  (built: string) =>
  (command: unknown): boolean =>
    Predicate.isString(command) &&
    (Str.endsWith(built)(command) ||
      pipe(ENTRY_PREFIXES, Arr.some(coversByEntry(tasks)(built)(command))));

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

/** @internal */
export const sectionWeakenings = (
  config: FinalConfig,
  expected: Expectations,
): readonly Weakening[] => [...hookWeakenings(config, expected)];
