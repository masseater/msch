import { testNamedRule } from "./selector-rule.test.support.ts";
import { TEST_HONESTY_RULES } from "./test-honesty-rules.ts";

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
