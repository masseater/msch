import { presets as effectPresets } from "@effect/tsgo/oxlint-presets";
import htmlReact from "@html-eslint/eslint-plugin-react";
import eslintReact from "@r_masseater/oxlint-typed-rules/react";
import { Array as Arr, Record as Rec, String as Str, Struct, pipe } from "effect";
import reactHooks from "eslint-plugin-react-hooks";

import decisionPlugin from "./decision-rules.ts";

/** Turns rule names into a settings record that reports each of them as an error. */
const asErrors = (names: readonly string[]): Readonly<Record<string, "error">> =>
  Rec.fromEntries(
    pipe(
      names,
      Arr.map((name) => [name, "error"] as const),
    ),
  );

/** Enables every rule of a plugin as an error, prefixed with the plugin's name. */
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

/**
 * Recommended React Hooks rules, renamed to the JS plugin namespace the preset loads them under.
 * @hime5 msch.lint-config.react-hooks-rule-names
 */
const reactHooksRuleNames = pipe(
  Struct.keys(reactHooks.configs["recommended-latest"].rules),
  Arr.map(Str.replace("react-hooks/", "react-hooks-js/")),
);

/**
 * React Hooks rules set to error, also used to skip duplicates from the ESLint React preset.
 * @hime5 msch.lint-config.react-hooks-rules
 */
const reactHooksRules = asErrors(reactHooksRuleNames);

/**
 * Strict TypeScript rules of ESLint React that React Hooks does not already cover.
 * @hime5 msch.lint-config.eslint-react-rule-names
 */
const eslintReactRuleNames = pipe(
  Rec.keys(eslintReact.configs["strict-typescript"].rules ?? {}),
  Arr.filter(
    (name) => !(Str.replace("@eslint-react/", "react-hooks-js/")(name) in reactHooksRules),
  ),
);

/**
 * Every rule in the Effect tsgo presets, all of which the preset enables.
 * @hime5 msch.lint-config.effect-rule-names
 */
const effectRuleNames = pipe(
  Rec.values(effectPresets),
  Arr.flatMap((preset) => Struct.keys(preset.rules ?? {})),
);

/**
 * Rules from the HTML React, React Hooks, ESLint React and Effect plugins, all enforced as errors.
 * @hime5 msch.lint-config.plugin-rules
 */
export const pluginRules: Readonly<Record<string, "error">> = {
  ...asErrors(Rec.keys(htmlReact.configs.all.rules ?? {})),
  ...reactHooksRules,
  ...asErrors(eslintReactRuleNames),
  ...asErrors(effectRuleNames),
};

/**
 * Namespace of the preset's own decision rules plugin.
 * @hime5 msch.lint-config.decision-plugin-name
 */
export const decisionPluginName = decisionPlugin.meta.name;

/**
 * Every decision rule enabled as an error.
 * @hime5 msch.lint-config.decision-rules
 */
export const decisionRules = allRulesOf({
  prefix: decisionPluginName,
  rules: decisionPlugin.rules,
});

/**
 * Decision rules switched off, for test files where those decisions do not apply.
 * @hime5 msch.lint-config.decision-test-rules
 */
export const decisionTestRules = pipe(
  decisionRules,
  Rec.map(() => "off" as const),
);

/**
 * Table parts of shadcn where restyling alignment, numeric spacing and caption margins is allowed.
 * @hime5 msch.lint-config.shadcn-restyle-contracts
 */
export const shadcnRestyleContracts = [
  { pattern: "^Table(Head|Cell)$", allow: ["text-alignment", "fvn-spacing"] },
  { pattern: "^TableCaption$", allow: ["caption", "text-alignment", "mt-*", "mb-*"] },
];

export { jsdocRules } from "./jsdoc.config.ts";
export { webGuidanceRules } from "./web-guidance.config.ts";
