import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noProductionInOracleSlots } from "./no-production-in-oracle-slots.ts";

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

/** @hime5 msch.test.oracle-rules.no-production-in-oracle-slots.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.no-production-in-oracle-slots.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("no-production-in-oracle-slots", noProductionInOracleSlots, {
  valid: [
    'import { Array as Arr } from "effect";\nimport * as fc from "fast-check";\nimport { oracleProperty, pass } from "@tanstack/oracles";\nimport type { Plan } from "./prod.ts";\nimport { CASES } from "./prod.test.fixture.ts";\nimport { runProd } from "./prod.ts";\noracleProperty({ id: "p", owns: ["src/prod.ts#runProd"], histories: { arbitrary: fc.constantFrom(...CASES) }, model: (n: Plan) => Arr.of(n), driver: (n, observe) => { observe("out", runProd(n)); }, check: () => pass });\n',
    'import { Array as Arr } from "effect";\nimport * as fc from "fast-check";\nimport { oracleProperty, pass } from "@tanstack/oracles";\nimport type { Plan } from "./prod.ts";\nimport { CASES } from "#/prod.test.fixture.ts";\nimport { runProd } from "./prod.ts";\noracleProperty({ id: "p", owns: ["src/prod.ts#runProd"], histories: { arbitrary: fc.constantFrom(...CASES) }, model: (n: Plan) => Arr.of(n), driver: (n, observe) => { observe("out", runProd(n)); }, check: () => pass });\n',
  ],
  invalid: [
    reported(
      'import { runProd } from "./prod.ts";\noracleProperty({ id: "p", owns: ["src/prod.ts#runProd"], model: (n) => runProd(n), driver: () => {} });\n',
    ),
    reported(
      'import { runProd } from "./prod.ts";\nconst helper = (n: number) => runProd(n);\noracleProperty({ id: "p", owns: ["src/prod.ts#runProd"], model: (n) => helper(n), driver: () => {} });\n',
    ),
    reported(
      'oracleProperty({ id: "p", owns: ["src/prod.ts#runProd"], model: async () => await import("./prod.ts"), driver: () => {} });\n',
    ),
    reported(
      'oracleProperty({ id: "p", owns: ["src/prod.ts#runProd"], model: () => require("./prod.ts"), driver: () => {} });\n',
    ),
    reported('oracleProperty({ id: "p", model: () => 1, driver: () => {} });\n'),
    reported('oracleProperty({ id: "p", owns: [], model: () => 1, driver: () => {} });\n'),
    reported(
      'oracleProperty({ id: "p", owns: ["src/prod.ts"], model: () => 1, driver: () => {} });\n',
    ),
    reported(
      'oracleProperty({ id: "p", owns: ["lib/prod.ts#fn"], model: () => 1, driver: () => {} });\n',
    ),
  ],
});
