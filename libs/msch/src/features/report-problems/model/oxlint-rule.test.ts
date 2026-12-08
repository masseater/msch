import type { Problem } from "@r_masseater/repo-kit/problem";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschPlugin } from "./oxlint-rule.ts";

/**
 * Repository root the rule tester runs in.
 * @hime5 msch.test.oxlint-rule.cwd
 */
const CWD = "/repository";

/**
 * File the recorded problem points at.
 * @hime5 msch.test.oxlint-rule.flagged-file
 */
const FLAGGED = "/repository/src/flagged.ts";

/**
 * msch finding the oxlint rule must report at its line and column.
 * @hime5 msch.test.oxlint-rule.problem
 */
const problem: Problem = {
  file: FLAGGED,
  line: 2,
  column: 14,
  rule: "library-value-set",
  message: "The values ascending, descending restate a dependency type.",
};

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

new RuleTester({ cwd: CWD }).run("vocabulary", mschPlugin(() => [problem]).rules.vocabulary, {
  valid: [{ code: "type Order = string;\n", filename: "/repository/src/clean.ts" }],
  invalid: [
    {
      code: "const a = 1;\ntype Order = 'ascending' | 'descending';\n",
      filename: FLAGGED,
      errors: [
        {
          message:
            "[library-value-set] The values ascending, descending restate a dependency type.",
          line: 2,
          column: 13,
        },
      ],
    },
  ],
});
