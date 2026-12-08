import type { UserConfig } from "vite-plus";

/** @hime5 msch.test-rules.lint-rules */
type LintRules = NonNullable<NonNullable<UserConfig["lint"]>["rules"]>;

/** @hime5 msch.test-rules.vitest-rules */
export const testRules = {
  "vitest/expect-expect": [
    "error",
    { assertFunctionNames: ["expect", "expect*", "assert*", "waitFor*", "run", "*.run"] },
  ],
  "vitest/valid-expect": ["error", { maxArgs: 2 }],
  "vitest/valid-title": ["error", { allowArguments: true }],
  "vitest/prefer-called-times": "off",
  "vitest/prefer-import-in-mock": "off",
  "vitest/no-standalone-expect": "off",
  "vitest/no-conditional-in-test": "off",
  "vitest/require-test-timeout": "off",
  "vitest/prefer-expect-assertions": "off",
  "vitest/require-top-level-describe": "off",
  "vitest/no-importing-vitest-globals": "off",
  "vitest/require-hook": "off",
  "vitest/no-hooks": "off",
  "vitest/consistent-test-it": "off",
  "vitest/prefer-describe-function-title": "off",
  "vitest/prefer-lowercase-title": "off",
  "vitest/prefer-to-be-truthy": "off",
  "vitest/prefer-to-be-falsy": "off",
  "vitest/padding-around-after-all-blocks": "off",
  "vitest/padding-around-test-blocks": "off",
  "vitest/max-expects": "off",
} satisfies LintRules;

/** @hime5 msch.test-rules.honesty-rules */
export const testHonestyRules = {
  "msch-lint/no-test-doubles": "error",
  "msch-lint/no-flake-masking": "error",
} satisfies LintRules;
