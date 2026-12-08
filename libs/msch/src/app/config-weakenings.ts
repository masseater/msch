import { Array as Arr, Equal, Option, Record as Rec, pipe } from "effect";

import { decisionTestRules, lint as preset } from "#/features/define-lint-preset/index.ts";
import { TASK_NAMES } from "#/shared/workspace/index.ts";

import { builtWeakenings } from "./built-weakenings.ts";
import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig, Section, Weakening } from "./config-sections.ts";
import { sectionWeakenings } from "./section-weakenings.ts";

/**
 * Severities that keep a rule on in an override.
 * @hime5 msch.config-weakenings.enabled-severities
 */
const ENABLED = ["error", "deny"];

/**
 * Length of a rule entry that holds a severity without options.
 * @hime5 msch.config-weakenings.severity-only
 */
const SEVERITY_ONLY = 1;

/**
 * Rule sets msch itself turns down in overrides, which are not reported as weakenings.
 * @hime5 msch.config-weakenings.msch-relaxations
 */
const MSCH_RELAXATIONS: readonly Section[] = [
  { "react/jsx-props-no-spreading": "off" },
  { "import/no-default-export": "off" },
  decisionTestRules,
];

/** Reads the severity from a rule entry, whether written alone or as the head of a list. */
const severityOf = (value: unknown): unknown =>
  pipe(
    listOf(value),
    Arr.head,
    Option.getOrElse(() => value),
  );

/** Tells whether a rule entry carries options after its severity. */
const hasOptions = (value: unknown): boolean => Arr.length(listOf(value)) > SEVERITY_ONLY;

/** Yields a weakening only when the setting was not kept. */
const unless = (kept: boolean, weakening: Weakening): readonly Weakening[] =>
  Arr.filter([weakening], () => !kept);

/** Tells whether an override is one the msch lint preset contributes. */
const isPresetOverride = (override: unknown): boolean =>
  pipe(
    preset.overrides,
    Arr.some((built) => Equal.equals(built, override)),
  );

/** Tells whether an override's rules are one of the relaxations msch makes on purpose. */
const isMschRelaxation = (override: Section): boolean =>
  pipe(
    MSCH_RELAXATIONS,
    Arr.some((rules) => Equal.equals(rules, override["rules"])),
  );

/** Reports a rule an override turns off or whose preset options it changes. */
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

/** Reports the weakened rules of one lint override, skipping overrides msch builds itself. */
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

/** Reports weakened rules across every lint override of a config. */
const lintWeakenings = (enabledRules: ReadonlySet<string>, lint: unknown): readonly Weakening[] =>
  pipe(listOf(sectionOf(lint)["overrides"]), Arr.flatMap(overrideWeakenings(enabledRules)));

/** Reports a verify task that runs the tests, which belong only to ci. */
const testInVerify = (run: unknown): readonly Weakening[] => {
  const tasks = sectionOf(sectionOf(run)["tasks"]);
  const dependsOn = listOf(sectionOf(tasks[TASK_NAMES.verify])["dependsOn"]);
  return unless(!Arr.contains(dependsOn, TASK_NAMES.test), {
    anchor: TASK_NAMES.verify,
    message:
      "verify runs the test task. Tests run in CI through the ci task, so verify, which the pre-push hook runs, leaves them out.",
  });
};

/**
 * Lists every way a final config loosens what msch builds: lint rules, tasks, hooks and sections.
 * @internal
 */
export const weakeningsOf =
  (expected: Expectations) =>
  (config: FinalConfig): readonly Weakening[] => [
    ...lintWeakenings(expected.enabledRules, config.lint),
    ...testInVerify(config.run),
    ...sectionWeakenings(config, expected),
    ...builtWeakenings(expected.built)(config),
  ];
