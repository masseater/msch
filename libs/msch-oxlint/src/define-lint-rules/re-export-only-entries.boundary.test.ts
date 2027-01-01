import { Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/** @hime5 msch.test.re-export-only-entries.message */
const MESSAGE =
  'An index file is only the entry of its directory: it holds nothing but `export { name } from "./file.ts"`. Move everything else, imports included, into a file named after what it does, and re-export from there the names that other modules use.';

/** @hime5 msch.test.re-export-only-entries.rule */
const rule = pipe(
  Record.get(mschLintPlugin.rules, "re-export-only-entries"),
  Option.getOrThrowWith(() => new Error("rule re-export-only-entries is missing")),
);

const invalidAt =
  (line: number) =>
  (
    code: string,
  ): {
    readonly code: string;
    readonly errors: [{ readonly message: string; readonly line: number }];
  } => ({
    code,
    errors: [{ message: MESSAGE, line }],
  });

/** @hime5 msch.test.re-export-only-entries.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.test.re-export-only-entries.second-line */
const SECOND_LINE = 2;

const onFirstLine = invalidAt(FIRST_LINE);

const onSecondLine = invalidAt(SECOND_LINE);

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
  "re-export-only-entries",
  rule,
  {
    valid: [
      'export { parse } from "./parse.ts";\nexport type { Parsed } from "./parse.ts";\n',
      'export { type Parsed, parse as read } from "./parse.ts";\n',
      'export { default } from "./plugin.ts";\n',
      'export { mschLintPlugin as default } from "./plugin.ts";\n',
      'export { Effect } from "effect";\n',
      'export * from "./parse.ts";\nexport * as parse from "./parse.ts";\n',
    ],
    invalid: [
      onFirstLine("export const limit = 1;\n"),
      onFirstLine("export function parse() {}\n"),
      onFirstLine("export class Parser {}\n"),
      onFirstLine("export interface Parsed {}\n"),
      onFirstLine("export type Parsed = string;\n"),
      onFirstLine("export enum Kind { A }\n"),
      onFirstLine("export default {};\n"),
      onFirstLine("export {};\n"),
      onFirstLine('import "./styles.css";\n'),
      onFirstLine('import { parse } from "./parse.ts";\n\nexport { parse };\n'),
      onFirstLine('import { parse } from "./parse.ts";\n\nexport const read = parse;\n'),
      onFirstLine('declare module "./parse.ts" {}\n'),
      onSecondLine('export { parse } from "./parse.ts";\nparse();\n'),
      onSecondLine('export { parse } from "./parse.ts";\nconst limit = 1;\nconst size = 2;\n'),
    ],
  },
);
