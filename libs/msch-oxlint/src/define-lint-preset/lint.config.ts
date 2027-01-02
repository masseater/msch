import { presets as effectPresets } from "@effect/tsgo/oxlint-presets";
import drizzlePlugin from "@r_masseater/oxlint-typed-rules-drizzle";
import { Array as Arr, Record as Rec, Struct, pipe } from "effect";

import { decisionPlugin } from "./decision-questions/index.ts";

const asErrors = (names: readonly string[]): Readonly<Record<string, "error">> =>
  Rec.fromEntries(
    pipe(
      names,
      Arr.map((name) => [name, "error"] as const),
    ),
  );

export const allRulesOf = ({
  prefix,
  rules,
}: Readonly<{ prefix: string; rules: Readonly<Record<string, unknown>> }>): Readonly<
  Record<string, "error">
> =>
  asErrors(
    pipe(
      Rec.keys(rules),
      Arr.map((rule) => `${prefix}/${rule}`),
    ),
  );

/** @hime5 msch.lint-config.effect-rule-names */
const effectRuleNames = pipe(
  Rec.values(effectPresets),
  Arr.flatMap((preset) => Struct.keys(preset.rules ?? {})),
);

/** @hime5 msch.lint-config.plugin-rules */
export const pluginRules = asErrors(effectRuleNames);

/** @hime5 msch.lint-config.drizzle-rules */
export const drizzleRules = allRulesOf({ prefix: "drizzle", rules: drizzlePlugin.rules });

/** @hime5 msch.lint-config.decision-plugin-name */
export const decisionPluginName = decisionPlugin.meta.name;

/** @hime5 msch.lint-config.decision-rules */
export const decisionRules = allRulesOf({
  prefix: decisionPluginName,
  rules: decisionPlugin.rules,
});

export { jsdocRules } from "./jsdoc.config.ts";
export { webGuidanceRules } from "./web-guidance.config.ts";
