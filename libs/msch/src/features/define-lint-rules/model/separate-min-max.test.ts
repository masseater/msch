import { Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/**
 * Report expected when one query selects both min and max, which makes SQLite scan every row in
 * range.
 * @hime5 msch.test.separate-min-max.message
 */
const MESSAGE =
  "Select min and max in separate queries. SQLite uses an index for a lone min or max only, so one select with both reads every row in the range, and D1 bills each row read.";

/**
 * Lint rule under test, taken from the msch lint plugin.
 * @hime5 msch.test.separate-min-max.rule
 */
const rule = pipe(
  Record.get(mschLintPlugin.rules, "separate-min-max"),
  Option.getOrThrowWith(() => new Error("rule separate-min-max is missing")),
);

/** Case of code the rule must report once with its message. */
const invalid = (
  code: string,
): { readonly code: string; readonly errors: [{ readonly message: string }] } => ({
  code,
  errors: [{ message: MESSAGE }],
});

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

new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } }).run(
  "separate-min-max",
  rule,
  {
    valid: [
      "const f = (db) => db.select({ first: min(t.id) }).from(t);\n",
      "const f = (db) => db.select({ newest: max(t.id) }).from(t);\n",
      "const f = (db) => db.select({ first: min(t.id), total: count() }).from(t);\n",
      "const f = (db) => db.select({ a: min(t.id), b: min(t.day) }).from(t);\n",
      "const f = (db) => db.select().from(t);\n",
      "const f = (a, b) => Math.min(a, b) + Math.max(a, b);\n",
    ],
    invalid: [
      invalid("const f = (db) => db.select({ first: min(t.id), newest: max(t.id) }).from(t);\n"),
      invalid(
        "const f = (db) => db.select({ newest: max(t.id), count: count(), first: min(t.id) }).from(t);\n",
      ),
    ],
  },
);
