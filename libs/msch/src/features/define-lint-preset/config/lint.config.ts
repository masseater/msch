import { presets as effectPresets } from "@effect/tsgo/oxlint-presets";
import htmlReact from "@html-eslint/eslint-plugin-react";
import eslintReact from "@r_masseater/oxlint-typed-rules/react";
import { Array as Arr, Record as Rec, String as Str, Struct, pipe } from "effect";
import reactHooks from "eslint-plugin-react-hooks";

import decisionPlugin from "./decision-rules.ts";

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

/** @hime5 msch.lint-config.react-hooks-rule-names Recommended React Hooks rules, renamed to the JS plugin namespace the preset loads them under. */
const reactHooksRuleNames = pipe(
  Struct.keys(reactHooks.configs["recommended-latest"].rules),
  Arr.map(Str.replace("react-hooks/", "react-hooks-js/")),
);

/** @hime5 msch.lint-config.react-hooks-rules React Hooks rules set to error, also used to skip duplicates from the ESLint React preset. */
const reactHooksRules = asErrors(reactHooksRuleNames);

/** @hime5 msch.lint-config.eslint-react-rule-names Strict TypeScript rules of ESLint React that React Hooks does not already cover. */
const eslintReactRuleNames = pipe(
  Rec.keys(eslintReact.configs["strict-typescript"].rules ?? {}),
  Arr.filter(
    (name) => !(Str.replace("@eslint-react/", "react-hooks-js/")(name) in reactHooksRules),
  ),
);

/** @hime5 msch.lint-config.effect-rule-names Every rule in the Effect tsgo presets, all of which the preset enables. */
const effectRuleNames = pipe(
  Rec.values(effectPresets),
  Arr.flatMap((preset) => Struct.keys(preset.rules ?? {})),
);

/** @hime5 msch.lint-config.plugin-rules Rules from the HTML React, React Hooks, ESLint React and Effect plugins, all enforced as errors. */
export const pluginRules: Readonly<Record<string, "error">> = {
  ...asErrors(Rec.keys(htmlReact.configs.all.rules ?? {})),
  ...reactHooksRules,
  ...asErrors(eslintReactRuleNames),
  ...asErrors(effectRuleNames),
};

/** @hime5 msch.lint-config.decision-plugin-name Namespace of the preset's own decision rules plugin. */
export const decisionPluginName = decisionPlugin.meta.name;

/** @hime5 msch.lint-config.decision-rules Every decision rule enabled as an error. */
export const decisionRules = allRulesOf({
  prefix: decisionPluginName,
  rules: decisionPlugin.rules,
});

/** @hime5 msch.lint-config.decision-test-rules Decision rules switched off, for test files where those decisions do not apply. */
export const decisionTestRules = pipe(
  decisionRules,
  Rec.map(() => "off" as const),
);

/** @hime5 msch.lint-config.shadcn-restyle-contracts Table parts of shadcn where restyling alignment, numeric spacing and caption margins is allowed. */
export const shadcnRestyleContracts = [
  { pattern: "^Table(Head|Cell)$", allow: ["text-alignment", "fvn-spacing"] },
  { pattern: "^TableCaption$", allow: ["caption", "text-alignment", "mt-*", "mb-*"] },
];

export { jsdocRules } from "./jsdoc.config.ts";
export { webGuidanceRules } from "./web-guidance.config.ts";
