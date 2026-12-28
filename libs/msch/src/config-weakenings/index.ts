import { inspect } from "node:util";

import { lint as preset } from "@r_masseater/msch-oxlint/define-lint-preset";
import type { repeatsOf } from "@r_masseater/msch-oxlint/define-lint-preset";
import { canonicalRule, ruleNameOf } from "@r_masseater/msch-oxlint/oxlint-rule-name";
import { TASK_NAMES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Equal, Option, Record as Rec, pipe } from "effect";

import { builtWeakenings } from "./built-weakenings.ts";
import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig, Weakening } from "./config-sections.ts";
import { sectionWeakenings } from "./section-weakenings.ts";

type FallowRepeat = ReturnType<typeof repeatsOf>[number];

/** @hime5 msch.config-weakenings.enabled-severities */
const ENABLED = ["error", "deny"];

/** @hime5 msch.config-weakenings.severity-only */
const SEVERITY_ONLY = 1;

const severityOf = (value: unknown): unknown =>
  pipe(
    listOf(value),
    Arr.head,
    Option.getOrElse(() => value),
  );

const hasOptions = (value: unknown): boolean => Arr.length(listOf(value)) > SEVERITY_ONLY;

const unless = (kept: boolean, weakening: Weakening): readonly Weakening[] =>
  Arr.filter([weakening], () => !kept);

const isEnabled = (value: unknown): boolean => Arr.contains(ENABLED, severityOf(value));

/** @hime5 msch.config-weakenings.native-plugins */
const NATIVE_PLUGINS: ReadonlySet<string> = new Set(preset().plugins);

const byCanonicalName = (rules: unknown): ReadonlyMap<string, unknown> => {
  const entries = Rec.toEntries(sectionOf(rules));
  return new Map(
    pipe(
      entries,
      Arr.map(([name, value]) => [canonicalRule(name), value] as const),
    ),
  );
};

/** @hime5 msch.config-weakenings.preset-rules */
const PRESET_RULES = byCanonicalName(preset().rules);

const presetEnables = (name: string): boolean => {
  const { plugin } = ruleNameOf(name);
  const canonical = canonicalRule(name);
  if (PRESET_RULES.has(canonical)) {
    return isEnabled(PRESET_RULES.get(canonical));
  }
  return NATIVE_PLUGINS.has(plugin);
};

const overrideEnables =
  (name: string) =>
  (override: unknown): boolean => {
    const rules = byCanonicalName(sectionOf(override)["rules"]);
    return isEnabled(rules.get(canonicalRule(name)));
  };

const ruleWeakening =
  (built: readonly unknown[]) =>
  ([name, value]: readonly [string, unknown]): readonly Weakening[] => {
    const isSet = presetEnables(name) || pipe(built, Arr.some(overrideEnables(name)));
    return [
      ...unless(isEnabled(value), {
        anchor: name,
        message: `The lint configuration sets ${name} to ${String(severityOf(value))}. Rules are not turned off in a repository that uses msch: fix what the rule reports, or fix the rule in msch.`,
      }),
      ...unless(!(hasOptions(value) && isSet), {
        anchor: name,
        message: `The lint configuration changes the options of ${name}, which the msch preset already sets. Options of preset rules are not changed: fix what the rule reports, or change the rule in msch.`,
      }),
    ];
  };

const lintWeakenings = (built: readonly unknown[], given: unknown): readonly Weakening[] => {
  const { rules, overrides } = sectionOf(given);
  const addedRules = pipe(
    Rec.toEntries(sectionOf(rules)),
    Arr.filter(([name, value]) => !Equal.equals(PRESET_RULES.get(name), value)),
  );
  const addedOverrides = pipe(
    listOf(overrides),
    Arr.filter((override) => !pipe(built, Arr.some(Equal.equals(override)))),
    Arr.flatMap((override) => {
      const section = sectionOf(override);
      return Rec.toEntries(sectionOf(section["rules"]));
    }),
  );
  return pipe([...addedRules, ...addedOverrides], Arr.flatMap(ruleWeakening(built)));
};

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
    ...lintWeakenings(expected.lintOverrides, config.lint),
    ...testInVerify(config.run),
    ...sectionWeakenings(config, expected),
    ...builtWeakenings(expected.built)(config),
    ...fallowRepeats(expected.fallowRepeats),
  ];
export { recordBuilt } from "./built-config.ts";
export { expectations, resolvedConfig } from "./check-expectations.ts";
export { listOf, sectionOf } from "./config-sections.ts";
export type { FinalConfig, Section } from "./config-sections.ts";
export { gitHooksOf } from "./git-hooks.ts";
