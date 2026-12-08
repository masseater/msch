import type { Restriction } from "./selector-rule.ts";

/**
 * Selector rules that keep tests honest by banning vi.mock style test doubles and retries that hide
 * flaky tests.
 * @hime5 msch.test-honesty-rules.rules
 */
export const TEST_HONESTY_RULES: Readonly<Record<string, Restriction>> = {
  "no-test-doubles": {
    message: "依存の振る舞いを差し替えない。Effect の Layer を差し替えるか、本物の実装を使う",
    selectors: [
      'CallExpression[callee.object.name="vi"][callee.property.name=/^(mock|doMock)$/]',
      'CallExpression[callee.object.name="vi"][callee.property.name="stubGlobal"]',
    ],
  },
  "no-flake-masking": {
    message: "再試行や flakyTest で不安定なテストを隠さない。待つ対象のイベントを await して直す",
    selectors: [
      'Property[key.name="retry"]:not([value.type=/FunctionExpression$/])',
      'MemberExpression[property.name="retry"]',
      'MemberExpression[property.name="flakyTest"]',
    ],
  },
};
