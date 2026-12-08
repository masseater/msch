import { fileURLToPath } from "node:url";

import tanstackQuery from "@r_masseater/oxlint-typed-rules/tanstack-query";
import tanstackRouter from "@r_masseater/oxlint-typed-rules/tanstack-router";
import { plugin as shadcn } from "@shadcn/lint";
import baselineJs from "eslint-plugin-baseline-js";
import type { UserConfig } from "vite-plus";

import { DECISION_MODEL, DECISION_TIMEOUT_MS, generated } from "#/shared/config/index.ts";

import {
  alchemyOverride,
  commandsOverride,
  removalPolicyOverride,
  resourceRules,
} from "./lint-overrides.config.ts";
import {
  allRulesOf,
  decisionPluginName,
  decisionRules,
  jsdocRules,
  pluginRules,
  shadcnRestyleContracts,
  webGuidanceRules,
} from "./lint.config.ts";
import { testHonestyRules, testRules } from "./test-rules.config.ts";

/** Shape of the lint section of a Vite+ config. */
type LintConfig = NonNullable<UserConfig["lint"]>;

/**
 * Pattern letting shadcn read theme colors from any imported package stylesheet except Tailwind's
 * own.
 * @hime5 msch.preset.package-stylesheets-but-tailwind
 */
const PACKAGE_STYLESHEETS_BUT_TAILWIND = "^(?!tailwindcss(?:/|$))";

/** Turns a module specifier into the file path oxlint loads it from. */
const resolved = (specifier: string): string => fileURLToPath(import.meta.resolve(specifier));

/**
 * Package holding the typed oxlint rules the preset loads.
 * @hime5 msch.preset.typed-rules-package
 */
const typedRules = "@r_masseater/oxlint-typed-rules";

/**
 * JavaScript lint plugins the preset loads with their resolved paths.
 * @hime5 msch.preset.js-plugins
 */
const jsPlugins = [
  { name: "vite-plus", specifier: resolved("vite-plus/oxlint-plugin") },
  { name: "tanstack-query", specifier: resolved(`${typedRules}/tanstack-query`) },
  { name: "tanstack-router", specifier: resolved(`${typedRules}/tanstack-router`) },
  { name: "tanstack-start", specifier: resolved(`${typedRules}/tanstack-start`) },
  { name: "drizzle", specifier: resolved(`${typedRules}/drizzle`) },
  { name: "react-hooks-js", specifier: resolved("eslint-plugin-react-hooks") },
  { name: "@eslint-react", specifier: resolved(`${typedRules}/react`) },
  { name: "@remotion", specifier: resolved(`${typedRules}/remotion`) },
  { name: "shadcn", specifier: resolved("@shadcn/lint") },
  { name: "baseline-js", specifier: resolved("@r_masseater/msch/baseline-rules") },
  { name: "@html-eslint/react", specifier: resolved("@html-eslint/eslint-plugin-react") },
  { name: "eslint-js", specifier: resolved("oxlint-plugin-eslint") },
  { name: "jsdoc-js", specifier: resolved("eslint-plugin-jsdoc") },
  { name: decisionPluginName, specifier: resolved("@r_masseater/msch/decision-rules") },
  { name: "msch-lint", specifier: resolved("@r_masseater/msch/lint-rules") },
];

/**
 * Rule settings applied to every file in a repository using the preset.
 * @hime5 msch.preset.rules
 */
const rules = {
  "vite-plus/prefer-vite-plus-imports": "error",
  "tanstack-start/no-async-client-component": "error",
  "tanstack-start/no-client-code-in-server-component": "error",
  ...allRulesOf({ prefix: "tanstack-query", rules: tanstackQuery.rules }),
  ...allRulesOf({ prefix: "tanstack-router", rules: tanstackRouter.rules }),
  "drizzle/enforce-delete-with-where": ["error", { drizzleObjectName: ["db"] }],
  "drizzle/enforce-update-with-where": ["error", { drizzleObjectName: ["db"] }],
  ...allRulesOf({ prefix: "shadcn", rules: shadcn.rules }),
  "shadcn/no-restyle": ["error", { contracts: shadcnRestyleContracts }],
  ...allRulesOf({ prefix: "baseline-js", rules: baselineJs.rules }),
  ...baselineJs.configs.recommended().rules,
  "baseline-js/use-baseline": [
    "error",
    {
      available: "widely",
      ignoreFeatures: ["top-level-await"],
      includeWebApis: { preset: "auto" },
      includeJsBuiltins: { preset: "auto" },
    },
  ],
  ...pluginRules,
  "eslint/capitalized-comments": "off",
  "eslint/sort-imports": "off",
  "eslint/sort-keys": "off",
  "import/no-named-export": "off",
  "import/prefer-default-export": "off",
  "import/group-exports": "off",
  "import/exports-last": "off",
  "import/no-namespace": "off",
  ...testRules,
  ...webGuidanceRules,
  "msch-lint/array-from-async": "error",
  "msch-lint/declared-arguments": "error",
  "msch-lint/ecosystem-readers": "error",
  "msch-lint/explicit-import-path": "error",
  "msch-lint/get-or-insert": "error",
  "msch-lint/mcp-tool-layer": "error",
  "msch-lint/namespace-as-value": "error",
  "msch-lint/main-through-node-main": "error",
  "msch-lint/inline-exports": "error",
  "msch-lint/ui-state-in-atoms": "error",
  "msch-lint/no-hand-written-sql": "error",
  "msch-lint/platform-node-by-module": "error",
  "msch-lint/readonly-parameters": "error",
  "msch-lint/separate-min-max": "error",
  "msch-lint/typed-calls-not-reflect": "error",
  "react/react-in-jsx-scope": "off",
  "eslint/no-undef": "off",
  "typescript/promise-function-async": "off",
  "react/forbid-component-props": "off",
  "oxc/no-rest-spread-properties": "off",
  "node/no-top-level-await": "off",
  "import/no-nodejs-modules": "off",
  "import/no-unassigned-import": ["error", { allow: ["**/*.css", "reflect-metadata"] }],
  "eslint/new-cap": ["error", { capIsNew: false }],
  "eslint/one-var": ["error", "never"],
  "unicorn/relative-url-style": ["error", "always"],
  "eslint/id-length": ["error", { exceptions: ["x", "y"] }],
  ...jsdocRules,
  ...resourceRules,
  "effecttsgo/missing-pipeable-signature": "off",
  "typescript/prefer-readonly-parameter-types": "off",
  "eslint/no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
  "react/function-component-definition": [
    "error",
    { namedComponents: "arrow-function", unnamedComponents: "arrow-function" },
  ],
  "typescript/no-empty-interface": ["error", { allowSingleExtends: true }],
  "typescript/no-empty-object-type": ["error", { allowInterfaces: "with-single-extends" }],
  "react/jsx-filename-extension": ["error", { extensions: [".tsx"] }],
  "react/only-export-components": ["error", { allowExportNames: ["Route"] }],
} satisfies LintConfig["rules"];

/**
 * Relaxes Effect and Node rules for composite action scripts that Node runs without dependencies.
 * @hime5 msch.preset.action-scripts-override
 */
const actionScriptsOverride = {
  files: [".github/**/*.ts"],
  rules: {
    "baseline-js/use-baseline": "off",
    "effecttsgo/async-function": "off",
    "effecttsgo/global-console": "off",
    "effecttsgo/global-fetch": "off",
    "effecttsgo/global-json": "off",
    "effecttsgo/node-builtin-import": "off",
    "effecttsgo/prefer-effect-array": "off",
    "effecttsgo/prefer-effect-record": "off",
    "effecttsgo/prefer-effect-string": "off",
    "effecttsgo/process-env": "off",
    "eslint/no-console": "off",
    "eslint/no-undefined": "off",
    "import/no-relative-parent-imports": "off",
    "node/no-process-env": "off",
    "node/no-sync": "off",
    "oxc/no-async-await": "off",
    "unicorn/no-process-exit": "off",
  },
} satisfies NonNullable<LintConfig["overrides"]>[number];

/**
 * Globs of test and test-support files.
 * @hime5 msch.preset.tests
 */
const TESTS = ["**/*.test.ts", "**/*.test.tsx", "**/*.test.support.ts"];

/**
 * File-specific rule changes for production code, actions, configs, commands and tests.
 * @hime5 msch.preset.overrides
 */
const overrides = [
  { files: ["**/*.{ts,tsx}"], excludeFiles: TESTS, rules: decisionRules },
  removalPolicyOverride,
  actionScriptsOverride,
  alchemyOverride,
  {
    files: ["**/*.config.ts", "**/alchemy.*.ts", "**/decision-rules.ts"],
    rules: { "import/no-default-export": "off" },
  },
  commandsOverride,
  {
    files: ["**/*.test.ts", "**/*.test.tsx", "**/*.test.support.ts", "**/vite.config.ts"],
    rules: { "msch-lint/declared-arguments": "off", ...testHonestyRules },
  },
  {
    files: ["**/vite.config.ts"],
    rules: {
      "eslint/max-lines": "off",
      "eslint/max-lines-per-function": "off",
      "baseline-js/use-baseline": "off",
    },
  },
] satisfies LintConfig["overrides"];

/**
 * Shared lint configuration every repository uses, with every category as an error and type-aware
 * checks.
 * @hime5 msch.preset.lint
 */
export const lint = {
  ignorePatterns: generated,
  plugins: [
    "eslint",
    "typescript",
    "unicorn",
    "oxc",
    "import",
    "react",
    "react-perf",
    "jsx-a11y",
    "jsdoc",
    "vitest",
    "promise",
    "node",
    "effecttsgo",
  ],
  categories: {
    correctness: "error",
    suspicious: "error",
    pedantic: "error",
    perf: "error",
    style: "error",
    restriction: "error",
    nursery: "error",
  },
  jsPlugins,
  rules,
  overrides,
  settings: {
    shadcn: { themeImports: [PACKAGE_STYLESHEETS_BUT_TAILWIND] },
    [decisionPluginName]: {
      model: DECISION_MODEL,
      timeoutMs: DECISION_TIMEOUT_MS,
      ci: "skip",
    },
  },
  options: {
    typeAware: true,
    typeCheck: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
} satisfies LintConfig;
