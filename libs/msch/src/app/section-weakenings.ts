import {
  Array as Arr,
  Equal,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  Struct,
  pipe,
} from "effect";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig, Section, Weakening } from "./config-sections.ts";
import { SUBJECT_SCRIPT } from "./repository-commit.ts";

const withoutOptedRules = (section: string, value: unknown): unknown => {
  if (section !== "commitlint") {
    return value;
  }
  const commitlint = sectionOf(value);
  const rules = Struct.omit(sectionOf(commitlint["rules"]), [SUBJECT_SCRIPT]);
  if (Rec.isEmptyRecord(rules)) {
    return Struct.omit(commitlint, ["rules"]);
  }
  return { ...commitlint, rules };
};

const fixedWeakenings = (config: FinalConfig, expected: Expectations): readonly Weakening[] =>
  pipe(
    Rec.toEntries(expected.fixed),
    Arr.filter(
      ([section, built]) => !Equal.equals(withoutOptedRules(section, config[section]), built),
    ),
    Arr.map(([section]): Weakening => ({
      anchor: section,
      message: `${section} differs from what repositoryConfig builds, so msch's ${section} settings do not apply. Leave the ${section} section as repositoryConfig builds it.`,
    })),
  );

const builtSections = ["wism", "dependencyRules", "test"] as const;

const missingSections = (config: FinalConfig): readonly Weakening[] =>
  pipe(
    builtSections,
    Arr.filter((section) => Predicate.isUndefined(config[section])),
    Arr.map((section): Weakening => ({
      anchor: "defineConfig",
      message: `vite.config.ts has no ${section} section, so the checks msch builds into it do not run. Spread repositoryConfig from @r_masseater/msch/config into defineConfig.`,
    })),
  );

const RUN_PREFIX = "vp run ";

const tasksRunBy =
  (tasks: Section) =>
  (command: string): readonly string[] => {
    const named = Str.slice(RUN_PREFIX.length)(command);
    const dependsOn = listOf(sectionOf(tasks[named])["dependsOn"]);
    return [named, ...pipe(dependsOn, Arr.filter(Predicate.isString))];
  };

const runCommandOf = (command: string): Option.Option<string> =>
  pipe(
    Str.lastIndexOf(RUN_PREFIX)(command),
    Option.map((index) => Str.slice(index)(command)),
  );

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
): readonly Weakening[] => [
  ...fixedWeakenings(config, expected),
  ...missingSections(config),
  ...hookWeakenings(config, expected),
];
