import { Array as Arr, Equal, Option, Predicate, Record as Rec, Struct, pipe } from "effect";

import { listOf, sectionOf } from "./config-sections.ts";
import type { FinalConfig, Section, Weakening } from "./config-sections.ts";

/**
 * Config sections that must equal what repositoryConfig builds, compared as a whole.
 * @hime5 msch.built-weakenings.whole-sections
 */
const WHOLE_SECTIONS = [
  "commitlint",
  "dependencyRules",
  "h56m",
  "wism",
  "textlint",
  "y8",
  "fu4",
  "staged",
  "fmt",
  "lint",
] as const;

/**
 * Finding for a vite.config.ts that never calls repositoryConfig.
 * @hime5 msch.built-weakenings.not-built
 */
const NOT_BUILT: Weakening = {
  anchor: "defineConfig",
  message:
    "vite.config.ts does not call repositoryConfig from @r_masseater/msch/config, so msch cannot tell which of its settings the repository left out or changed. Spread repositoryConfig into defineConfig.",
};

/** Drops the plugin instances from a section, since functions never compare equal. */
const withoutPlugins = (project: unknown): unknown =>
  pipe(
    Option.some(project),
    Option.filter(Predicate.isObject),
    Option.map((found) => Struct.omit(sectionOf(found), ["plugins"])),
    Option.getOrElse(() => project),
  );

/**
 * Sections whose plugins are compared without their instances.
 * @hime5 msch.built-weakenings.implemented-plugins
 */
const IMPLEMENTED_PLUGINS: ReadonlySet<string> = new Set(["wism"]);

/** Prepares a section value for comparison, dropping plugins where they hold functions. */
const comparable = (section: string, value: unknown): unknown =>
  pipe(
    Option.some(value),
    Option.filter(() => IMPLEMENTED_PLUGINS.has(section)),
    Option.map(withoutPlugins),
    Option.getOrElse(() => value),
  );

/** Reports every whole section that differs from the one repositoryConfig builds. */
const wholeWeakenings = (config: FinalConfig, built: FinalConfig): readonly Weakening[] =>
  pipe(
    WHOLE_SECTIONS,
    Arr.filter((section) => {
      const expected = comparable(section, built[section]);
      return !Equal.equals(comparable(section, config[section]), expected);
    }),
    Arr.map((section): Weakening => ({
      anchor: section,
      message: `${section} differs from what repositoryConfig builds from the options vite.config.ts gives it, so msch's ${section} settings do not all apply. Pass the change through repositoryConfig's options, or change msch.`,
    })),
  );

/** Reads the name a Vitest project gives itself, if any. */
const testNameOf = (project: unknown): Option.Option<string> => {
  const test = sectionOf(sectionOf(project)["test"]);
  return pipe(Option.some(test["name"]), Option.filter(Predicate.isString));
};

/** Names a Vitest project for a message, by its path or its test name. */
const projectName = (project: unknown): string =>
  pipe(
    Option.some(project),
    Option.filter(Predicate.isString),
    Option.orElse(() => testNameOf(project)),
    Option.getOrElse(() => "a project"),
  );

/** Reports Vitest projects left out and a changed passWithNoTests. */
const testWeakenings = (config: FinalConfig, built: FinalConfig): readonly Weakening[] => {
  const test = sectionOf(config.test);
  const builtTest = sectionOf(built.test);
  const projects = pipe(listOf(test["projects"]), Arr.map(withoutPlugins));
  return [
    ...pipe(
      listOf(builtTest["projects"]),
      Arr.filter((project) => {
        const expected = withoutPlugins(project);
        return !pipe(projects, Arr.some(Equal.equals(expected)));
      }),
      Arr.map((project): Weakening => ({
        anchor: "test",
        message: `test.projects leaves out ${projectName(project)}, which repositoryConfig builds from the workspaces, so its tests never run. Keep every project repositoryConfig builds and add others after them.`,
      })),
    ),
    ...Arr.filter(
      [
        {
          anchor: "passWithNoTests",
          message:
            "test.passWithNoTests differs from what repositoryConfig builds. Leave it as repositoryConfig builds it.",
        },
      ],
      () => !Equal.equals(test["passWithNoTests"], builtTest["passWithNoTests"]),
    ),
  ];
};

/** Reads a task's cache settings without the untracked env list, which a repository may extend. */
const cacheOf = (task: Section): unknown =>
  pipe(
    Option.some(task["cache"]),
    Option.filter(Predicate.isObject),
    Option.map((cache) => Struct.omit(sectionOf(cache), ["untrackedEnv"])),
    Option.getOrElse(() => task["cache"]),
  );

/** Reports a built task whose command, cache or dependencies were changed. */
const taskWeakenings =
  (tasks: Section) =>
  ([name, builtTask]: readonly [string, unknown]): readonly Weakening[] => {
    const task = sectionOf(tasks[name]);
    const expected = sectionOf(builtTask);
    const dependsOn = listOf(task["dependsOn"]);
    const changed = [
      ...Arr.filter(["command"], () => !Equal.equals(task["command"], expected["command"])),
      ...Arr.filter(["cache"], () => !Equal.equals(cacheOf(task), cacheOf(expected))),
      ...Arr.filter(["dependsOn"], () =>
        Arr.some(listOf(expected["dependsOn"]), (needed) => !Arr.contains(dependsOn, needed)),
      ),
    ];
    return pipe(
      changed,
      Arr.map((part): Weakening => ({
        anchor: name,
        message: `The ${part} of the ${name} task differs from what repositoryConfig builds, so the task does not do or cache what msch set. Leave the task as repositoryConfig builds it; add work under another task name, or pass it in run.tasks.`,
      })),
    );
  };

/** Reports a changed run cache and every built task that was altered. */
const runWeakenings = (config: FinalConfig, built: FinalConfig): readonly Weakening[] => {
  const run = sectionOf(config.run);
  const builtRun = sectionOf(built.run);
  const builtTasks = Rec.toEntries(sectionOf(builtRun["tasks"]));
  const tasks = sectionOf(run["tasks"]);
  return [
    ...Arr.filter(
      [
        {
          anchor: "run",
          message:
            "run.cache differs from what repositoryConfig builds, so tasks do not cache or share their results as msch set. Pass the remote cache through run.remoteCache of repositoryConfig.",
        },
      ],
      () => !Equal.equals(run["cache"], builtRun["cache"]),
    ),
    ...pipe(builtTasks, Arr.flatMap(taskWeakenings(tasks))),
  ];
};

/**
 * Reports every difference from the config repositoryConfig builds, or that it was not called at
 * all.
 * @internal
 */
export const builtWeakenings =
  (built: Option.Option<FinalConfig>) =>
  (config: FinalConfig): readonly Weakening[] =>
    Option.match(built, {
      onNone: () => [NOT_BUILT],
      onSome: (made) => [
        ...wholeWeakenings(config, made),
        ...testWeakenings(config, made),
        ...runWeakenings(config, made),
      ],
    });
