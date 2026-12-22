import { inspect } from "node:util";

import { Array as Arr, Equal, Option, Record as Rec, pipe } from "effect";

import {
  alchemyRuntimeClassRules,
  decisionTestRules,
  lint as preset,
} from "#/define-lint-preset/index.ts";
import type { FallowRepeat } from "#/define-lint-preset/index.ts";
import { TASK_NAMES, modRules } from "#/workspace/index.ts";

import { builtWeakenings } from "./built-weakenings.ts";
import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig, Section, Weakening } from "./config-sections.ts";
import { sectionWeakenings } from "./section-weakenings.ts";

/** @hime5 msch.config-weakenings.enabled-severities */
const ENABLED = ["error", "deny"];

/** @hime5 msch.config-weakenings.severity-only */
const SEVERITY_ONLY = 1;

/** @hime5 msch.config-weakenings.msch-relaxations */
const MSCH_RELAXATIONS: readonly Section[] = [
  { "react/jsx-props-no-spreading": "off" },
  { "import/no-default-export": "off" },
  alchemyRuntimeClassRules,
  decisionTestRules,
  modRules,
];

const severityOf = (value: unknown): unknown =>
  pipe(
    listOf(value),
    Arr.head,
    Option.getOrElse(() => value),
  );

const hasOptions = (value: unknown): boolean => Arr.length(listOf(value)) > SEVERITY_ONLY;

const unless = (kept: boolean, weakening: Weakening): readonly Weakening[] =>
  Arr.filter([weakening], () => !kept);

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
      message: `The lint configuration sets ${name} to ${String(severityOf(value))}. Rules are not turned off in a repository that uses msch: fix what the rule reports, or fix the rule in msch.`,
    }),
    ...unless(!(hasOptions(value) && enabledRules.has(name)), {
      anchor: name,
      message: `The lint configuration changes the options of ${name}, which the msch preset already sets. Options of preset rules are not changed: fix what the rule reports, or change the rule in msch.`,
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

/** @hime5 msch.config-weakenings.preset-rules */
const PRESET_RULES = sectionOf(preset.rules);

const rootRuleWeakenings = (rules: Section): readonly Weakening[] => {
  const weakening = ruleWeakening(new Set(Rec.keys(PRESET_RULES)));
  return pipe(
    Rec.toEntries(rules),
    Arr.filter(([name, value]) => !Equal.equals(PRESET_RULES[name], value)),
    Arr.flatMap(weakening),
  );
};

const lintWeakenings = (enabledRules: ReadonlySet<string>, lint: unknown): readonly Weakening[] => [
  ...rootRuleWeakenings(sectionOf(sectionOf(lint)["rules"])),
  ...pipe(listOf(sectionOf(lint)["overrides"]), Arr.flatMap(overrideWeakenings(enabledRules))),
];

const testInVerify = (run: unknown): readonly Weakening[] => {
  const tasks = sectionOf(sectionOf(run)["tasks"]);
  const dependsOn = listOf(sectionOf(tasks[TASK_NAMES.verify])["dependsOn"]);
  return unless(!Arr.contains(dependsOn, TASK_NAMES.test), {
    anchor: TASK_NAMES.verify,
    message:
      "verify runs the test task. Tests run in CI through the ci task, so verify, which the pre-push hook runs, leaves them out.",
  });
};

const fallowRepeats = (repeats: readonly FallowRepeat[]): readonly Weakening[] =>
  pipe(
    repeats,
    Arr.map(({ path, value }): Weakening => ({
      anchor: "fallow",
      message: `fallow.${path} adds ${inspect(value, { compact: true, breakLength: Infinity })}, which msch's fallow preset or what msch derives from the repository already holds. Remove it.`,
    })),
  );

/** @internal */
export const weakeningsOf =
  (expected: Expectations) =>
  (config: FinalConfig): readonly Weakening[] => [
    ...lintWeakenings(expected.enabledRules, config.lint),
    ...testInVerify(config.run),
    ...sectionWeakenings(config, expected),
    ...builtWeakenings(expected.built)(config),
    ...fallowRepeats(expected.fallowRepeats),
  ];
