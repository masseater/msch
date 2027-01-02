import type { Rule } from "vite-plus/lint/plugins";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { appliesRegExpIn } from "./regexp-use.ts";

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

/** @hime5 msch.test.regexp-use.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.regexp-use.one-error */
const ONE_ERROR = 1;

/** @hime5 msch.test.regexp-use.probe */
const probe: Rule = {
  meta: { type: "problem" },
  create: (context) => ({
    Program: (node): void => {
      if (appliesRegExpIn(node)) {
        context.report({ node, message: "applies a regular expression" });
      }
    },
  }),
};

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("regexp-use", probe, {
  valid: [
    'export const rules = [{ id: "token", regex: String.raw`[A-Za-z0-9]{32,}` }];\n',
    'export const filter = `secret matches "[A-Z]"`;\n',
    'const label = Option.match(found, { onNone: () => "", onSome: (x) => x });\n',
    'const parts = text.split(",").map((part) => part.replace("a", "b"));\n',
  ],
  invalid: [
    reported("const ok = /^[a-z]+$/u.test(name);\n"),
    reported('const pattern = new RegExp(source, "u");\n'),
    reported("const pattern = RegExp(source);\n"),
    reported('const found = text.match("[0-9]+");\n'),
    reported("const found = text.search(`[a-z]+`);\n"),
  ],
});
