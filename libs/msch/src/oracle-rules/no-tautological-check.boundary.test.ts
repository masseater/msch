import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noTautologicalCheck } from "./no-tautological-check.ts";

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

/** @hime5 msch.test.oracle-rules.no-tautological-check.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.no-tautological-check.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("no-tautological-check", noTautologicalCheck, {
  valid: [
    'oracleProperty({ id: "p", check: (_plan, observations, expected) => differs("out", "law", observations[0]?.value, expected) ?? pass });\n',
    'oracleProperty({ id: "p", check: (_plan, observations, expected) => { if (observations.length !== expected.length) { return violation("len", "mismatch"); } return pass; } });\n',
  ],
  invalid: [
    reported(
      'oracleProperty({ id: "p", check: (_plan, observations, expected) => { const unused = expected; return differs("out", "law", observations, observations) ?? pass; } });\n',
    ),
    reported(
      'oracleProperty({ id: "p", check: (_plan, observations, expected) => { expect(observations).toEqual(observations); return expected ? pass : pass; } });\n',
    ),
    reported(
      'oracleProperty({ id: "p", check: (_plan, observations, expected) => { if (expected === expected) { return observations.length > 0 ? pass : pass; } return pass; } });\n',
    ),
    reported(
      'oracleProperty({ id: "p", check: (_plan, observations) => { return observations.length > 0 ? pass : pass; } });\n',
    ),
    reported(
      'oracleProperty({ id: "p", check: (_plan, _observations, expected) => { return expected ? pass : pass; } });\n',
    ),
    reported(
      'oracleProperty({ id: "p", check: (_plan, observations, _expected) => { return observations ? pass : pass; } });\n',
    ),
  ],
});
