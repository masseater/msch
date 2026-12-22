import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noBoilerplateRegex } from "./no-boilerplate-regex.ts";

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

/** @hime5 msch.test.no-boilerplate-regex.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.no-boilerplate-regex.one-error */
const ONE_ERROR = 1;

/** @hime5 msch.test.no-boilerplate-regex.fixed */
const FIXED: Readonly<Record<string, { readonly output: string }>> = {
  "const parts = text.split(/,/u);\n": { output: 'const parts = text.split(",");\n' },
  'const once = text.replace(/foo/u, "bar");\n': {
    output: 'const once = text.replace("foo", "bar");\n',
  },
  'const all = text.replace(/foo/gu, "bar");\n': {
    output: 'const all = text.replaceAll("foo", "bar");\n',
  },
  'const viaStr = Str.replace(/foo/u, "bar")(text);\n': {
    output: 'const viaStr = Str.replace("foo", "bar")(text);\n',
  },
};

const reported = (
  code: string,
): { readonly code: string; readonly output?: string; readonly errors: number } => ({
  code,
  ...FIXED[code],
  errors: ONE_ERROR,
});

tester.run("no-boilerplate-regex", noBoilerplateRegex, {
  valid: [
    "const hasKanji = /\\p{Script=Han}/u.test(text);\n",
    'const normalized = text.replace(/\\s+/gu, " ");\n',
    "const Slug = Schema.String.pipe(Schema.isPattern(/^[a-z0-9-]+$/u));\n",
    "const Hex = Schema.String.pipe(Schema.isPattern(/^[0-9a-f]{8}$/u));\n",
    "const identToken = /[a-zA-Z_][a-zA-Z0-9_]*/y;\n",
    "const keywordToken = /^let/y;\n",
    "const heading = /^## /mu.test(markdown);\n",
    "const caseInsensitive = /readme/iu.test(name);\n",
    'const trailingZeros = value.replace(/\\.0+$/u, "");\n',
    "const decimalPart = /\\.\\d+$/u.test(value);\n",
    'const dynamic = new RegExp(pattern, "u");\n',
  ],
  invalid: [
    reported("const starts = /^prefix/u.test(text);\n"),
    reported("const ends = /suffix$/u.test(text);\n"),
    reported("const exact = /^exact$/u.test(text);\n"),
    reported("const contains = /needle/u.test(text);\n"),
    reported("const escaped = /a\\.b/u.test(text);\n"),
    reported("const parts = text.split(/,/u);\n"),
    reported('const once = text.replace(/foo/u, "bar");\n'),
    reported('const all = text.replace(/foo/gu, "bar");\n'),
    reported('const viaStr = Str.replace(/foo/u, "bar")(text);\n'),
    reported("const PREFIX = /^v1\\//u;\n"),
    reported("const isTs = /\\.tsx?$/u.test(file);\n"),
    reported("const isScript = /\\.(js|ts)$/u.test(file);\n"),
    reported("const isModule = /\\.[cm]?[jt]sx?$/u.test(file);\n"),
    reported("const isYaml = /\\.ya?ml$/iu.test(file);\n"),
    reported("const isDts = /\\.d\\.ts$/u.test(file);\n"),
    reported("const isJson = /\\.json$/u.test(file);\n"),
    reported("const isTest = /\\.test\\.[jt]sx?$/u.test(file);\n"),
    reported("const isHttp = /^https?:\\/\\//i.test(input);\n"),
    reported("const isWs = /^(?:https?|wss?):\\/\\//i.test(input);\n"),
    reported("const hasScheme = /^[a-z][a-z0-9+.-]*:\\/\\//i.test(input);\n"),
    reported("const isMailto = /^mailto:/i.test(input);\n"),
    reported('const ctor = new RegExp("^https?://", "i");\n'),
  ],
});
