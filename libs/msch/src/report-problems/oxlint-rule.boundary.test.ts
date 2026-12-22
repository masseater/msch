import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschPlugin } from "./oxlint-rule.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.test.oxlint-rule.cwd */
const CWD = "/repository";

/** @hime5 msch.test.oxlint-rule.flagged-file */
const FLAGGED = "/repository/src/flagged.ts";

/** @hime5 msch.test.oxlint-rule.problem */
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
