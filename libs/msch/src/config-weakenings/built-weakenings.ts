import { shownValue, withDifferingLines } from "@r_masseater/msch-workspace/differing-lines";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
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

import type { Expectations, FinalConfig, Section, Weakening } from "./config-sections.ts";

/** @hime5 msch.built-weakenings.sections-compared-by-part */
const COMPARED_BY_PART: readonly string[] = ["gitHooks", "run", "test"];

/** @hime5 msch.built-weakenings.not-built */
const NOT_BUILT: Weakening = {
  anchor: "defineConfig",
  message:
    "vite.config.ts does not call defineConfig from @r_masseater/msch, so msch cannot tell which of its settings the repository left out or changed. Export what that defineConfig returns.",
};

const withoutPlugins = (project: unknown): unknown =>
  pipe(
    Option.some(project),
    Option.filter(Predicate.isObject),
    Option.map((found) => Struct.omit(sectionOf(found), ["plugins"])),
    Option.getOrElse(() => project),
  );

/** @hime5 msch.built-weakenings.implemented-plugins */
const IMPLEMENTED_PLUGINS: ReadonlySet<string> = new Set(["wism"]);

const comparable = (section: string, value: unknown): unknown =>
  pipe(
    Option.some(value),
    Option.filter(() => IMPLEMENTED_PLUGINS.has(section)),
    Option.map(withoutPlugins),
    Option.getOrElse(() => value),
  );

const wholeWeakenings =
  (sections: readonly string[]) =>
  (config: FinalConfig, built: FinalConfig): readonly Weakening[] => {
    const given = sectionOf(config);
    const made = sectionOf(built);
    const compared = Arr.sort(Arr.difference(sections, COMPARED_BY_PART), Str.Order);
    return pipe(
      compared,
      Arr.map((section) => ({
        section,
        actual: comparable(section, given[section]),
        expected: comparable(section, made[section]),
      })),
      Arr.filter(({ actual, expected }) => !Equal.equals(actual, expected)),
      Arr.map(({ section, actual, expected }): Weakening => ({
        anchor: section,
        message: withDifferingLines(
          `${section} differs from what defineConfig builds from the options vite.config.ts gives it, so msch's ${section} settings do not all apply. Write the change in the object defineConfig takes, or change msch.`,
          shownValue(actual),
          shownValue(expected),
        ),
      })),
    );
  };

const testNameOf = (project: unknown): Option.Option<string> => {
  const test = sectionOf(sectionOf(project)["test"]);
  return pipe(Option.some(test["name"]), Option.filter(Predicate.isString));
};

const projectName = (project: unknown): string =>
  pipe(
    Option.some(project),
    Option.filter(Predicate.isString),
    Option.orElse(() => testNameOf(project)),
    Option.getOrElse(() => "a project"),
  );

const sequencerOf = (test: Section): unknown => sectionOf(test["sequence"])["sequencer"];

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
        message: `test.projects leaves out ${projectName(project)}, which defineConfig builds, so its tests never run. Keep every project defineConfig builds and write others in test.projects.`,
      })),
    ),
    ...Arr.filter(
      [
        {
          anchor: "passWithNoTests",
          message:
            "test.passWithNoTests differs from what defineConfig builds. Leave it as defineConfig builds it.",
        },
      ],
      () => !Equal.equals(test["passWithNoTests"], builtTest["passWithNoTests"]),
    ),
    ...Arr.filter(
      [
        {
          anchor: "sequencer",
          message:
            "test.sequence.sequencer differs from what defineConfig builds, so a test file can move to another shard when other files change, and a shard that skips what passed can leave it out. Leave it as defineConfig builds it.",
        },
      ],
      () => !Equal.equals(sequencerOf(test), sequencerOf(builtTest)),
    ),
  ];
};

const cacheOf = (task: Section): unknown =>
  pipe(
    Option.some(task["cache"]),
    Option.filter(Predicate.isObject),
    Option.map((cache) => Struct.omit(sectionOf(cache), ["untrackedEnv"])),
    Option.getOrElse(() => task["cache"]),
  );

const partOf = (task: Section, part: string): unknown =>
  pipe(
    Option.some(part),
    Option.filter((name) => name === "cache"),
    Option.match({ onNone: () => task[part], onSome: () => cacheOf(task) }),
  );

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
        message: withDifferingLines(
          `The ${part} of the ${name} task differs from what defineConfig builds, so the task does not do or cache what msch set. Leave the task as defineConfig builds it; add work under another task name, in the run.tasks that defineConfig takes.`,
          shownValue(partOf(task, part)),
          shownValue(partOf(expected, part)),
        ),
      })),
    );
  };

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
            "run.cache differs from what defineConfig builds, so tasks do not cache or share their results as msch set. Pass the remote cache as run.cache.remote of the object defineConfig takes.",
        },
      ],
      () => !Equal.equals(run["cache"], builtRun["cache"]),
    ),
    ...pipe(builtTasks, Arr.flatMap(taskWeakenings(tasks))),
  ];
};

/** @internal */
export const builtWeakenings =
  ({ built, sections }: Pick<Expectations, "built" | "sections">) =>
  (config: FinalConfig): readonly Weakening[] =>
    Option.match(built, {
      onNone: () => [NOT_BUILT],
      onSome: (made) => [
        ...wholeWeakenings(sections)(config, made),
        ...testWeakenings(config, made),
        ...runWeakenings(config, made),
      ],
    });
