import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { replayableSeed } from "./replayable-seed.ts";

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

/** @hime5 msch.test.oracle-rules.replayable-seed.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.replayable-seed.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("replayable-seed", replayableSeed, {
  valid: [
    'oracleProperty({ id: "p", histories: { arbitrary: arb } });\n',
    "oracleRandomParameters(100, replayConfig);\n",
    "const item = { seed: 42 };\n",
  ],
  invalid: [
    reported('oracleProperty({ id: "p", seed: 42, histories: { arbitrary: arb } });\n'),
    reported('oracleProperty({ id: "p", histories: { arbitrary: arb, seed: -123 } });\n'),
    reported("oracleRandomParameters(100, 42);\n"),
    reported("fc.assert(prop, { seed: 99 });\n"),
    reported('import { assert } from "fast-check";\nassert(prop, { seed: 99 });\n'),
    reported(
      'const SEED = 42;\noracleProperty({ id: "p", histories: { arbitrary: arb, seed: SEED } });\n',
    ),
    reported("const SEED = 42;\noracleRandomParameters(100, SEED);\n"),
  ],
});
