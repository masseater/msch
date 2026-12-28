import { presets as effectPresets } from "@effect/tsgo/oxlint-presets";
import htmlReact from "@html-eslint/eslint-plugin-react";
import drizzlePlugin from "@r_masseater/oxlint-typed-rules-drizzle";
import eslintReact from "@r_masseater/oxlint-typed-rules-react";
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

/** @hime5 msch.lint-config.react-hooks-rule-names */
const reactHooksRuleNames = pipe(
  Struct.keys(reactHooks.configs["recommended-latest"].rules),
  Arr.map(Str.replace("react-hooks/", "react-hooks-js/")),
);

/** @hime5 msch.lint-config.react-hooks-rules */
const reactHooksRules = asErrors(reactHooksRuleNames);

/** @hime5 msch.lint-config.eslint-react-rule-names */
const eslintReactRuleNames = pipe(
  Rec.keys(eslintReact.configs["strict-typescript"].rules ?? {}),
  Arr.filter(
    (name) => !(Str.replace("@eslint-react/", "react-hooks-js/")(name) in reactHooksRules),
  ),
);

/** @hime5 msch.lint-config.effect-rule-names */
const effectRuleNames = pipe(
  Rec.values(effectPresets),
  Arr.flatMap((preset) => Struct.keys(preset.rules ?? {})),
);

/** @hime5 msch.lint-config.plugin-rules */
export const pluginRules: Readonly<Record<string, "error">> = {
  ...asErrors(Rec.keys(htmlReact.configs.all.rules ?? {})),
  ...reactHooksRules,
  ...asErrors(eslintReactRuleNames),
  ...asErrors(effectRuleNames),
};

/** @hime5 msch.lint-config.drizzle-rules */
export const drizzleRules = allRulesOf({ prefix: "drizzle", rules: drizzlePlugin.rules });

/** @hime5 msch.lint-config.decision-plugin-name */
export const decisionPluginName = decisionPlugin.meta.name;

/** @hime5 msch.lint-config.decision-rules */
export const decisionRules = allRulesOf({
  prefix: decisionPluginName,
  rules: decisionPlugin.rules,
});

/** @hime5 msch.lint-config.shadcn-restyle-contracts */
export const shadcnRestyleContracts = [
  { pattern: "^Table(Head|Cell)$", allow: ["text-alignment", "fvn-spacing"] },
  { pattern: "^TableCaption$", allow: ["caption", "text-alignment", "mt-*", "mb-*"] },
];

export { jsdocRules } from "./jsdoc.config.ts";
export { webGuidanceRules } from "./web-guidance.config.ts";
