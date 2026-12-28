import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { pureOracleSlots } from "./pure-oracle-slots.ts";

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

/** @hime5 msch.test.oracle-rules.pure-oracle-slots.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.pure-oracle-slots.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("pure-oracle-slots", pureOracleSlots, {
  valid: [
    'oracleProperty({ id: "p", model: (plan) => new Date(plan.ms), driver: () => { Date.now(); Math.random(); fetch("https://example.com"); }, check: () => pass });\n',
    'oracleProperty({ id: "p", model: (fetch) => fetch(), driver: () => {}, check: () => pass });\n',
  ],
  invalid: [
    reported('oracleProperty({ id: "p", model: () => Date.now(), driver: () => {} });\n'),
    reported('oracleProperty({ id: "p", model: () => new Date(), driver: () => {} });\n'),
    reported(
      'oracleProperty({ id: "p", model: () => Temporal.Now.instant(), driver: () => {} });\n',
    ),
    reported('oracleProperty({ id: "p", model: () => performance.now(), driver: () => {} });\n'),
    reported('oracleProperty({ id: "p", model: () => Math.random(), driver: () => {} });\n'),
    reported('oracleProperty({ id: "p", model: () => crypto.randomUUID(), driver: () => {} });\n'),
    reported(
      'oracleProperty({ id: "p", model: (buf) => crypto.getRandomValues(buf), driver: () => {} });\n',
    ),
    reported(
      'oracleProperty({ id: "p", check: () => { setTimeout(() => {}, 0); return pass; }, driver: () => {} });\n',
    ),
    reported('oracleProperty({ id: "p", model: () => process.env.MODE, driver: () => {} });\n'),
    reported(
      'oracleProperty({ id: "p", resolve: () => fetch("https://example.com"), driver: () => {} });\n',
    ),
    reported(
      'const readClock = () => Date.now();\noracleProperty({ id: "p", model: () => readClock(), driver: () => {} });\n',
    ),
  ],
});
