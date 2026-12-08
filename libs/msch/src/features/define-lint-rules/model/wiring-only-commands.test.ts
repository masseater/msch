import { Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/**
 * Text reported when a command file holds more than its imports and the call that starts the
 * command.
 * @hime5 msch.test.wiring-only-commands.message
 */
const MESSAGE =
  "Keep a command file to its imports and the call that starts the command. Put functions and classes in a slice under src, where the same lint rules, tests and unused-code checks cover them as any other code.";

/**
 * Lint rule under test, taken from the msch lint plugin.
 * @hime5 msch.test.wiring-only-commands.rule
 */
const rule = pipe(
  Record.get(mschLintPlugin.rules, "wiring-only-commands"),
  Option.getOrThrowWith(() => new Error("rule wiring-only-commands is missing")),
);

/** Builds a rejected case for the given code that expects the single report. */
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
  "wiring-only-commands",
  rule,
  {
    valid: [
      'import { runCli } from "#/app/cli.ts";\n\nrunCli();\n',
      'import { enableCompileCache } from "node:module";\n\nenableCompileCache();\n\nconst { runCli } = await import("#/app/cli.ts");\n\nrunCli();\n',
    ],
    invalid: [
      invalid("const main = () => 1;\n\nmain();\n"),
      invalid("function main() {}\n\nmain();\n"),
      invalid("const main = function () {};\n\nmain();\n"),
      invalid("class Usage extends Error {}\n\nthrow new Usage();\n"),
    ],
  },
);
