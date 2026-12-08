import { Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/**
 * Message expected when a namespace import is used only for its members.
 * @hime5 msch.test.namespace-as-value.message
 */
const MESSAGE =
  "Import the members by name. A namespace import is only for code that uses the whole module as one value, such as Object.values(namespace).";

/**
 * Namespace import rule taken from the msch lint plugin, failing when the plugin no longer has it.
 * @hime5 msch.test.namespace-as-value.rule
 */
const rule = pipe(
  Record.get(mschLintPlugin.rules, "namespace-as-value"),
  Option.getOrThrowWith(() => new Error("rule namespace-as-value is missing")),
);

/** Builds a rule tester case that expects one namespace import report for the code. */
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
  "namespace-as-value",
  rule,
  {
    valid: [
      'import * as LANGUAGES from "linguist-languages";\nexport const all = Object.values(LANGUAGES);\n',
      'import * as LANGUAGES from "linguist-languages";\nexport const first = LANGUAGES.ABAP;\nexport const all = Object.values(LANGUAGES);\n',
      'import * as path from "node:path";\nexport const module = path;\n',
      'import { join } from "node:path";\nexport const joined = join("a", "b");\n',
    ],
    invalid: [
      invalid('import * as path from "node:path";\nexport const joined = path.join("a", "b");\n'),
      invalid(
        'import * as types from "./types.ts";\nexport const read = (value: types.Value): string => types.show(value);\n',
      ),
    ],
  },
);
