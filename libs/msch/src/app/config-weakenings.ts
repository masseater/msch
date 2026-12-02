import { Array as Arr, Equal, Option, Predicate, Record as Rec, pipe } from "effect";

import { TASK_NAMES } from "#/entities/workspace/index.ts";
import { decisionTestRules, lint as preset } from "#/features/define-lint-preset/index.ts";
import { exempt } from "#/shared/config/index.ts";

import { meteredCommand } from "./repository-tasks.ts";

export interface Weakening {
  readonly anchor: string;
  readonly message: string;
}

export interface FinalConfig {
  readonly lint?: unknown;
  readonly textlint?: unknown;
  readonly y8?: unknown;
  readonly run?: unknown;
  readonly h56m?: unknown;
}

export interface ExpectedText {
  readonly ignores: readonly string[];
  readonly builtRuleNames: readonly string[];
}

export interface ExpectedMarkdown {
  readonly ignores: readonly string[];
  readonly rules: Readonly<Record<string, unknown>>;
}

export interface Expectations {
  readonly enabledRules: ReadonlySet<string>;
  readonly text: ExpectedText;
  readonly markdown: ExpectedMarkdown;
  readonly tasks: Readonly<Record<string, unknown>>;
  readonly verifyTasks: readonly string[];
  readonly ciTasks: readonly string[];
  readonly secrets: unknown;
}

type Section = Readonly<Record<string, unknown>>;
type Weakenings = (value: unknown) => readonly Weakening[];

const PRESET_KEYS = ["categories", "plugins", "jsPlugins", "rules", "options", "settings"] as const;
const ENABLED = ["error", "deny"];
const SEVERITY_ONLY = 1;
const MSCH_RELAXATIONS: readonly Section[] = [
  { "react/jsx-props-no-spreading": "off" },
  { "import/no-default-export": "off" },
  decisionTestRules,
];

const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

const isSection = (value: unknown): value is Section =>
  Predicate.isObject(value) && !Arr.isArray(value);

const sectionOf = (value: unknown): Section =>
  pipe(
    Option.some(value),
    Option.filter(isSection),
    Option.getOrElse((): Section => ({})),
  );

const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.some(value),
    Option.filter(isList),
    Option.getOrElse((): readonly unknown[] => []),
  );

const severityOf = (value: unknown): unknown =>
  pipe(
    listOf(value),
    Arr.head,
    Option.getOrElse(() => value),
  );

const hasOptions = (value: unknown): boolean => Arr.length(listOf(value)) > SEVERITY_ONLY;

const unless = (kept: boolean, weakening: Weakening): readonly Weakening[] =>
  Arr.filter([weakening], () => !kept);

const whenPresent =
  (what: string, weakeningsIn: (section: Section) => readonly Weakening[]): Weakenings =>
  (value) =>
    Option.match(Option.fromUndefinedOr(value), {
      onNone: (): readonly Weakening[] => [
        {
          anchor: "defineConfig",
          message: `vite.config.ts has no ${what}. Spread repositoryConfig from @r_masseater/msch/config into defineConfig.`,
        },
      ],
      onSome: (present) => weakeningsIn(sectionOf(present)),
    });

const presetDifferences = (lint: Section): readonly Weakening[] =>
  pipe(
    PRESET_KEYS,
    Arr.filter((key) => !Equal.equals(lint[key], preset[key])),
    Arr.map((key): Weakening => ({
      anchor: "lint",
      message: `lint.${key} differs from the msch preset. Leave the lint section as repositoryConfig builds it; to add a rule, pass it in overrides or a workspace's msch.lint.overrides.`,
    })),
  );

const isPresetOverride = (override: unknown): boolean =>
  pipe(
    preset.overrides,
    Arr.some((built) => Equal.equals(built, override)),
  );

const isMschRelaxation = (override: Section): boolean =>
  pipe(
    MSCH_RELAXATIONS,
    Arr.some((rules) => Equal.equals(rules, override["rules"])),
  );

const ruleWeakening =
  (enabledRules: ReadonlySet<string>) =>
  ([name, value]: readonly [string, unknown]): readonly Weakening[] => [
    ...unless(Arr.contains(ENABLED, severityOf(value)), {
      anchor: name,
      message: `An override sets ${name} to ${String(severityOf(value))}. Rules are not turned off in a repository that uses msch: fix what the rule reports, or fix the rule in msch.`,
    }),
    ...unless(!(hasOptions(value) && enabledRules.has(name)), {
      anchor: name,
      message: `An override changes the options of ${name}, which the msch preset already sets. Options of preset rules are not changed per file: fix what the rule reports, or change the rule in msch.`,
    }),
  ];

const overrideWeakenings =
  (enabledRules: ReadonlySet<string>) =>
  (override: unknown): readonly Weakening[] => {
    const section = sectionOf(override);
    const builtByMsch = isPresetOverride(override) || isMschRelaxation(section);
    return pipe(
      Rec.toEntries(sectionOf(section["rules"])),
      Arr.filter(() => !builtByMsch),
      Arr.flatMap(ruleWeakening(enabledRules)),
    );
  };

const lintWeakenings = (enabledRules: ReadonlySet<string>): Weakenings =>
  whenPresent("lint section, so the msch preset does not run", (section) => [
    ...presetDifferences(section),
    ...unless(Equal.equals(section["ignorePatterns"], exempt), {
      anchor: "ignorePatterns",
      message:
        "lint.ignorePatterns differs from the files msch exempts (generated files, fixtures and upstream code). Files are not taken out of lint in a repository that uses msch.",
    }),
    ...pipe(listOf(section["overrides"]), Arr.flatMap(overrideWeakenings(enabledRules))),
  ]);

const isOff = (value: unknown): boolean =>
  value === false || pipe(Rec.values(sectionOf(value)), Arr.some(isOff));

const textRuleWeakenings =
  (expected: ExpectedText) =>
  (owner: string, rules: Section): readonly Weakening[] => [
    ...pipe(
      expected.builtRuleNames,
      Arr.filter((name) => !Rec.has(rules, name)),
      Arr.map((name): Weakening => ({
        anchor: "textlint",
        message: `${owner} does not run ${name}, which msch sets. Leave the textlint section as repositoryConfig builds it.`,
      })),
    ),
    ...pipe(
      Rec.toEntries(rules),
      Arr.filter(([, value]) => isOff(value)),
      Arr.map(([name]): Weakening => ({
        anchor: name,
        message: `${owner} turns off ${name} or one of its rules. Rules are not turned off in a repository that uses msch: rewrite the text, or fix the rule in msch.`,
      })),
    ),
  ];

const checkedBySources = (section: Section): readonly unknown[] =>
  pipe(
    listOf(section["sources"]),
    Arr.flatMap((source) => listOf(sectionOf(source)["files"])),
  );

const ignoredOutsideSources = (section: Section): readonly unknown[] => {
  const checked = checkedBySources(section);
  return pipe(
    listOf(section["ignores"]),
    Arr.filter((ignored) => !Arr.contains(checked, ignored)),
  );
};

const textWeakenings = (expected: ExpectedText): Weakenings =>
  whenPresent("textlint section, so the Japanese text checks do not run", (section) => [
    ...unless(Equal.equals(ignoredOutsideSources(section), expected.ignores), {
      anchor: "ignores",
      message:
        "textlint.ignores differs from the files msch exempts. Files are not taken out of the text checks in a repository that uses msch.",
    }),
    ...textRuleWeakenings(expected)("textlint", sectionOf(section["rules"])),
    ...pipe(
      listOf(section["sources"]),
      Arr.flatMap((source) =>
        textRuleWeakenings(expected)("A textlint source", sectionOf(sectionOf(source)["rules"])),
      ),
    ),
  ]);

const markdownWeakenings = (expected: ExpectedMarkdown): Weakenings =>
  whenPresent("y8 section, so the Markdown checks do not run", (section) => [
    ...unless(Equal.equals(section["ignores"], expected.ignores), {
      anchor: "ignores",
      message:
        "y8.ignores differs from the files msch exempts. Files are not taken out of the Markdown checks in a repository that uses msch.",
    }),
    ...unless(Equal.equals(section["rules"], expected.rules), {
      anchor: "y8",
      message:
        "y8.rules differs from what markdownOf builds. Markdown rules are not turned off or changed in a repository that uses msch.",
    }),
  ]);

const missingDependencies =
  (tasks: Section, task: string) =>
  (names: readonly string[]): readonly Weakening[] => {
    const dependsOn = listOf(sectionOf(tasks[task])["dependsOn"]);
    return pipe(
      names,
      Arr.filter((name) => !Arr.contains(dependsOn, name)),
      Arr.map((name): Weakening => ({
        anchor: task,
        message: `${task} does not run the ${name} task. Leave ${task} as repositoryConfig builds it.`,
      })),
    );
  };

const taskWeakenings = (run: unknown, expected: Expectations): readonly Weakening[] => {
  const tasks = sectionOf(sectionOf(run)["tasks"]);
  const dependsOn = listOf(sectionOf(tasks[TASK_NAMES.verify])["dependsOn"]);
  return [
    ...pipe(
      Rec.toEntries(expected.tasks),
      Arr.filter(([name, command]) => {
        const actual = sectionOf(tasks[name])["command"];
        return (
          !Equal.equals(actual, command) &&
          !(Predicate.isString(command) && Equal.equals(actual, meteredCommand(command)))
        );
      }),
      Arr.map(([name]): Weakening => ({
        anchor: "run",
        message: `The ${name} task does not run what msch builds for it. Leave msch's tasks as repositoryConfig builds them; add other work under another task name.`,
      })),
    ),
    ...missingDependencies(tasks, TASK_NAMES.verify)(expected.verifyTasks),
    ...unless(!Arr.contains(dependsOn, TASK_NAMES.test), {
      anchor: TASK_NAMES.verify,
      message:
        "verify runs the test task. Tests run in CI through the ci task, so verify, which the pre-push hook runs, leaves them out.",
    }),
    ...missingDependencies(tasks, "ci")(expected.ciTasks),
  ];
};

const secretWeakenings = (h56m: unknown, expected: unknown): readonly Weakening[] =>
  unless(Equal.equals(h56m, expected), {
    anchor: "h56m",
    message:
      "h56m differs from what secretsOf builds. Findings and files are not taken out of the secret scan in a repository that uses msch: remove the value, or fix the scan in msch when the value is public.",
  });

/** @internal */
export const weakeningsOf =
  (expected: Expectations) =>
  (config: FinalConfig): readonly Weakening[] => [
    ...lintWeakenings(expected.enabledRules)(config.lint),
    ...textWeakenings(expected.text)(config.textlint),
    ...markdownWeakenings(expected.markdown)(config.y8),
    ...taskWeakenings(config.run, expected),
    ...secretWeakenings(config.h56m, expected.secrets),
  ];
