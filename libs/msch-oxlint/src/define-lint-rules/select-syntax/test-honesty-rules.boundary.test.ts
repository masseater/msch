import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { selectorRule } from "./selector-rule.ts";
import type { Restriction } from "./selector-rule.ts";
import { TEST_HONESTY_RULES } from "./test-honesty-rules.ts";

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.test-honesty-rules.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.test-honesty-rules.once */
const ONCE = 1;

/** @hime5 msch.test.test-honesty-rules.twice */
const TWICE = 2;

/** @hime5 msch.test.test-honesty-rules.flagged */
interface Flagged {
  readonly code: string;
  readonly errors: { readonly message: string }[];
}

/** @hime5 msch.test.test-honesty-rules.named-rule-cases */
interface NamedRuleCases {
  readonly rules: Readonly<Record<string, Restriction>>;
  readonly name: string;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

const expecting =
  (message: string, times: number) =>
  (code: string): Flagged => ({
    code,
    errors: Arr.replicate({ message }, times),
  });

const testNamedRule = (cases: NamedRuleCases): void => {
  const restriction = pipe(
    Rec.get(cases.rules, cases.name),
    Option.getOrThrowWith(() => new Error(`rule ${cases.name} is missing`)),
  );
  const { message } = restriction;
  const once = pipe(cases.flaggedOnce, Arr.map(expecting(message, ONCE)));
  const twice = pipe(cases.flaggedTwice ?? [], Arr.map(expecting(message, TWICE)));
  tester.run(cases.name, selectorRule(restriction), {
    valid: [...cases.valid],
    invalid: [...once, ...twice],
  });
};

testNamedRule({
  rules: TEST_HONESTY_RULES,
  name: "no-test-doubles",
  valid: [
    'test("adds", () => { vi.useFakeTimers(); expect(1 + 1).toBe(2); });\n',
    'mock("./read.ts");\n',
  ],
  flaggedOnce: [
    'vi.mock("./read.ts");\n',
    'vi.mock("cloudflare:workers", () => ({ env: {} }));\n',
    'vi.doMock("node:fs");\n',
    'vi.stubGlobal("fetch", () => Promise.resolve(new Response()));\n',
    'vi.stubGlobal("navigator", {});\n',
  ],
});

testNamedRule({
  rules: TEST_HONESTY_RULES,
  name: "no-flake-masking",
  valid: [
    'test("reads", async () => { await ready; });\n',
    "const retries = 3;\n",
    "const message = { retry: () => { retried += 1; } };\n",
  ],
  flaggedOnce: [
    'test("reads", { retry: 3 }, async () => {});\n',
    "export default { test: { retry: 2 } };\n",
    'test.retry(3)("reads", () => {});\n',
    "it.effect.flakyTest(program);\n",
  ],
});
