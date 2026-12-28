import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noTestExportsOrImports } from "./no-test-exports-or-imports.ts";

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

/** @hime5 msch.test.oracle-rules.no-test-exports-or-imports.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.no-test-exports-or-imports.one-error */
const ONE_ERROR = 1;

/** @hime5 msch.test.oracle-rules.no-test-exports-or-imports.prod-file */
const PROD_FILE = "/repo/libs/sample/src/index.ts";

/** @hime5 msch.test.oracle-rules.no-test-exports-or-imports.test-file */
const TEST_FILE = "/repo/libs/sample/src/index.test.ts";

/** @hime5 msch.test.oracle-rules.no-test-exports-or-imports.boundary-file */
const BOUNDARY_FILE = "/repo/libs/sample/src/index.boundary.test.ts";

/** @hime5 msch.test.oracle-rules.no-test-exports-or-imports.fixture-file */
const FIXTURE_FILE = "/repo/libs/sample/src/index.test.fixture.ts";

tester.run("no-test-exports-or-imports", noTestExportsOrImports, {
  valid: [
    {
      filename: PROD_FILE,
      code: 'export const value = 1;\nimport { helper } from "./helper.ts";\n',
    },
    {
      filename: TEST_FILE,
      code: 'import { value } from "./index.ts";\nimport { CASES } from "./index.test.fixture.ts";\nconst local = [value, CASES];\n',
    },
    {
      filename: BOUNDARY_FILE,
      code: 'import { readFileSync } from "node:fs";\nimport { CASES } from "./index.test.fixture.ts";\nconst data = [readFileSync("x"), CASES];\n',
    },
    {
      filename: FIXTURE_FILE,
      code: "export const CASES = [1, 2, 3];\n",
    },
  ],
  invalid: [
    {
      filename: TEST_FILE,
      code: "export const fixture = 1;\n",
      errors: ONE_ERROR,
    },
    {
      filename: TEST_FILE,
      code: "export default function helper() { return 1; }\n",
      errors: ONE_ERROR,
    },
    {
      filename: BOUNDARY_FILE,
      code: 'export * from "./index.ts";\n',
      errors: ONE_ERROR,
    },
    {
      filename: PROD_FILE,
      code: 'import { fixture } from "./index.test.ts";\n',
      errors: ONE_ERROR,
    },
    {
      filename: PROD_FILE,
      code: 'import { fixture } from "#/index.test.ts";\n',
      errors: ONE_ERROR,
    },
    {
      filename: PROD_FILE,
      code: 'import { CASES } from "./index.test.fixture.ts";\n',
      errors: ONE_ERROR,
    },
    {
      filename: TEST_FILE,
      code: 'import { other } from "./other.boundary.test.tsx";\n',
      errors: ONE_ERROR,
    },
    {
      filename: PROD_FILE,
      code: 'const mod = await import("./index.test.ts");\n',
      errors: ONE_ERROR,
    },
    {
      filename: PROD_FILE,
      code: 'const mod = require("./index.test.ts");\n',
      errors: ONE_ERROR,
    },
  ],
});
