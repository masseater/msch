import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { oracleFileOnly } from "./oracle-file-only.ts";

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

/** @hime5 msch.test.oracle-rules.oracle-file-only.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.oracle-file-only.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("oracle-file-only", oracleFileOnly, {
  valid: [
    'oracleProperty({ id: "p", law: { statement: "idempotent", authority: "spec", limits: "ascii" }, owns: ["src/a.ts#fn"], histories: [], model: () => 1, driver: () => {}, check: (_p, _o, _e) => ({ kind: "pass" }) });\n',
    "expectTypeOf<string>().toEqualTypeOf<string>();\nassertType<number>(1);\n",
    'const LAW = { statement: "s", authority: "a", limits: "l" };\noracleProperty({ id: "p", law: LAW, owns: ["src/a.ts#fn"], histories: [], model: () => 1, driver: () => {}, check: (_p, _o, _e) => ({ kind: "pass" }) });\n',
  ],
  invalid: [
    reported('test("raw", () => {});\n'),
    reported('it("raw", () => {});\n'),
    reported('it.effect("raw", () => {});\n'),
    reported('describe("suite", () => {});\n'),
    reported('suite("suite", () => {});\n'),
    reported('bench("perf", () => {});\n'),
    reported('layer(testLayer)("suite", () => {});\n'),
    reported("fc.assert(fc.property(fc.integer(), () => true));\n"),
    reported(
      'import { assert, integer, property } from "fast-check";\nassert(property(integer(), () => true));\n',
    ),
    reported("fc.check(fc.property(fc.integer(), () => true));\n"),
    reported("fc.pre(true);\n"),
    reported('test.prop([fc.integer()])("x", () => {});\n'),
    reported("expect(1 + 1).toBe(2);\n"),
    reported("expect(value).toMatchSnapshot();\n"),
    reported("expect(value).toMatchInlineSnapshot();\n"),
    reported('oracleProperty({ id: "p", histories: [] });\n'),
    reported(
      'oracleProperty({ id: "p", law: { statement: "", authority: "a", limits: "l" }, histories: [] });\n',
    ),
    reported(
      'oracleProperty({ id: "p", law: { statement: "s", authority: "a" }, histories: [] });\n',
    ),
  ],
});
