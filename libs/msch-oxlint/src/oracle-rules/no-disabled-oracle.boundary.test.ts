import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noDisabledOracle } from "./no-disabled-oracle.ts";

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

/** @hime5 msch.test.oracle-rules.no-disabled-oracle.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.no-disabled-oracle.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("no-disabled-oracle", noDisabledOracle, {
  valid: [
    'oracleProperty({ id: "p", histories: { arbitrary: arb, numRuns: 100 } });\n',
    'oracleProperty({ id: "p", histories: { enumerated: [1, 2, 3], count: 3 } });\n',
    'test("runs unconditionally", () => { if (ok) { doWork(); } });\n',
    'layer(fixtureLayer)("suite", (it) => { it.effect("runs", () => work()); });\n',
    "oracleRandomParameters(100, replay);\n",
  ],
  invalid: [
    reported('test.skip("skipped", () => {});\n'),
    reported('it.only("focused", () => {});\n'),
    reported('it.todo("todo");\n'),
    reported('test.fails("fails", () => {});\n'),
    reported('describe.skipIf(cond)("suite", () => {});\n'),
    reported('test.runIf(cond)("cond", () => {});\n'),
    reported('if (flag) { oracleProperty({ id: "p", histories: [] }); }\n'),
    reported('if (flag) { layer(fixtureLayer)("suite", () => {}); }\n'),
    reported('for (const x of items) { test("in loop", () => {}); }\n'),
    reported('flag && it("logical", () => {});\n'),
    reported('oracleProperty({ id: "p", histories: { arbitrary: arb, numRuns: 50 } });\n'),
    reported('oracleProperty({ id: "p", histories: { arbitrary: arb, trials: 10 } });\n'),
    reported(
      'const RUNS = 40;\noracleProperty({ id: "p", histories: { arbitrary: arb, runs: RUNS } });\n',
    ),
    reported("oracleRandomParameters(25, replay);\n"),
    reported("const RUNS = 50;\noracleRandomParameters(RUNS, replay);\n"),
  ],
});
