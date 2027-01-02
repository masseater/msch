import { fileURLToPath } from "node:url";

import { SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { DECISION_MODEL, DECISION_TIMEOUT_MS, generated } from "@r_masseater/msch-vocabulary";
import baselineJs from "eslint-plugin-baseline-js";
import type { UserConfig } from "vite-plus";

import {
  commandsOverride,
  entriesOverride,
  resourceRules,
  sourcePolicyOverride,
} from "./lint-overrides.config.ts";
import {
  allRulesOf,
  decisionPluginName,
  decisionRules,
  drizzleRules,
  jsdocRules,
  pluginRules,
  webGuidanceRules,
} from "./lint.config.ts";
import { testHonestyRules, testRules } from "./test-rules.config.ts";

type LintConfig = NonNullable<UserConfig["lint"]>;

const resolved = (specifier: string): string => fileURLToPath(import.meta.resolve(specifier));

/** @hime5 msch.preset.js-plugins */
const jsPlugins = [
  { name: "vite-plus", specifier: resolved("vite-plus/oxlint-plugin") },
  { name: "drizzle", specifier: resolved("@r_masseater/oxlint-typed-rules-drizzle") },
  { name: "baseline-js", specifier: resolved("@r_masseater/msch/baseline-rules") },
  { name: decisionPluginName, specifier: resolved("@r_masseater/msch/decision-rules") },
  { name: "msch-lint", specifier: resolved("@r_masseater/msch/lint-rules") },
  { name: "msch-oracle", specifier: resolved("@r_masseater/msch/oracle-rules") },
];

/** @hime5 msch.preset.rules */
const rules = {
  "vite-plus/prefer-vite-plus-imports": "error",
  ...drizzleRules,
  "drizzle/enforce-delete-with-where": ["error", { drizzleObjectName: ["db"] }],
  "drizzle/enforce-update-with-where": ["error", { drizzleObjectName: ["db"] }],
  ...allRulesOf({ prefix: "baseline-js", rules: baselineJs.rules }),
  ...baselineJs.configs.recommended().rules,
  "baseline-js/use-baseline": [
    "error",
    {
      available: "widely",
      ignoreFeatures: ["top-level-await", "regexp-escape"],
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
  "msch-lint/effect-gen-in-fn": "error",
  "msch-lint/effect-fn-named-generator": "error",
  "msch-lint/effect-fn-unnamed": "error",
  "msch-lint/explicit-import-path": "error",
  "msch-lint/get-or-insert": "error",
  "msch-lint/namespace-as-value": "error",
  "msch-lint/main-through-start": "error",
  "msch-lint/inline-exports": "error",
  "msch-lint/no-boilerplate-regex": "error",
  "msch-lint/no-hand-written-sql": "error",
  "msch-lint/no-type-erasure": "error",
  "msch-lint/platform-node-by-module": "error",
  "msch-lint/readonly-parameters": "error",
  "msch-lint/selective-error-recovery": "error",
  "msch-lint/separate-min-max": "error",
  "msch-lint/typed-calls-not-reflect": "error",
  "react/react-in-jsx-scope": "off",
  "eslint/no-undef": "off",
  "typescript/promise-function-async": "off",
  "react/forbid-component-props": "off",
  "oxc/no-rest-spread-properties": "off",
  "node/no-top-level-await": "off",
  "import/no-nodejs-modules": "off",
  "import/no-unassigned-import": [
    "error",
    { allow: ["**/*.css", "reflect-metadata", "@r_masseater/vpa-*"] },
  ],
  "eslint/new-cap": ["error", { capIsNew: false }],
  "eslint/no-magic-numbers": ["error", { ignoreTypeIndexes: true }],
  "eslint/one-var": ["error", "never"],
  "unicorn/relative-url-style": ["error", "always"],
  "eslint/id-length": ["error", { exceptions: ["x", "y"] }],
  ...jsdocRules,
  ...resourceRules,
  "effecttsgo/catch-to-ignore": "off",
  "effecttsgo/catch-to-or-else-succeed": "off",
  "effecttsgo/effect-fn-opportunity": "off",
  "effecttsgo/missing-pipeable-signature": "off",
  "effecttsgo/experimental-api-usage": "off",
  "effecttsgo/unstable-api-usage": "off",
  "typescript/prefer-readonly-parameter-types": "off",
  "eslint/no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
  "react/function-component-definition": [
    "error",
    { namedComponents: "arrow-function", unnamedComponents: "arrow-function" },
  ],
  "typescript/no-empty-interface": ["error", { allowSingleExtends: true }],
  "typescript/no-empty-object-type": ["error", { allowInterfaces: "with-single-extends" }],
  "react/jsx-filename-extension": ["error", { extensions: [SCRIPT_EXTENSION.tsx] }],
  "react/only-export-components": ["error", { allowExportNames: ["Route"] }],
} satisfies LintConfig["rules"];

/** @hime5 msch.preset.action-scripts-override */
const actionScriptsOverride = {
  files: [".github/**/*.ts"],
  rules: {
    "msch-lint/plain-function-is-pure": "off",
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

/** @hime5 msch.preset.tests */
const TESTS = ["**/*.test.ts", "**/*.test.tsx", "**/*.test.fixture.ts"];

/** @hime5 msch.preset.test-max-lines */
const TEST_MAX_LINES = 1500;

/** @hime5 msch.preset.overrides */
const overrides = [
  {
    files: ["**/*.{ts,tsx}"],
    excludeFiles: TESTS,
    rules: { ...decisionRules, "msch-lint/plain-function-is-pure": "error" },
  },
  sourcePolicyOverride,
  actionScriptsOverride,
  {
    files: ["**/*.config.ts", "**/alchemy.*.ts", "**/decision-rules.ts"],
    rules: { "import/no-default-export": "off" },
  },
  commandsOverride,
  entriesOverride,
  {
    files: [...TESTS, "**/vite.config.ts"],
    rules: { "msch-lint/declared-arguments": "off", ...testHonestyRules },
  },
  {
    files: TESTS,
    rules: {
      "msch-lint/no-type-erasure": "off",
      "eslint/max-lines": [
        "error",
        { max: TEST_MAX_LINES, skipComments: true, skipBlankLines: true },
      ],
    },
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

/** @hime5 msch.preset.lint */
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
    [decisionPluginName]: {
      model: DECISION_MODEL,
      timeoutMs: DECISION_TIMEOUT_MS,
    },
  },
  options: {
    typeAware: true,
    typeCheck: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
} satisfies LintConfig;
