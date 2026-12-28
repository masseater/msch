import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { probeForm } from "./probe-form.ts";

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

/** @hime5 msch.test.oracle-rules.probe-form.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.probe-form.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("probe-form", probeForm, {
  valid: [
    'const probing = typeof process === "undefined" ? false : process.env.NODE_ENV !== "production";\nfunction run(flag: boolean) {\n  probing && globalThis.__oracleProbe?.("pkg#state", flag);\n}\n',
    'function run(flag: boolean) {\n  process.env.NODE_ENV !== "production" && globalThis.__oracleProbe?.("pkg#state", flag);\n}\n',
    'function run(flag: boolean) {\n  if (process.env.NODE_ENV !== "production") {\n    globalThis.__oracleProbe?.("pkg#state", flag);\n  }\n}\n',
    "declare global { var __oracleProbe: ((name: string, condition: unknown) => void) | undefined; }\n",
  ],
  invalid: [
    reported('globalThis.__oracleProbe?.("pkg#state", true);\n'),
    reported('__oracleProbe("pkg#state", true);\n'),
    reported(
      'const probing = process.env.NODE_ENV !== "production";\nprobing && globalThis.__oracleProbe("pkg#state", true);\n',
    ),
    reported(
      'const probing = process.env.NODE_ENV !== "production";\nprobing && globalThis.__oracleProbe?.("invalid-no-hash", true);\n',
    ),
    reported(
      'const probing = process.env.NODE_ENV !== "production";\nconst label = "pkg#state";\nprobing && globalThis.__oracleProbe?.(label, true);\n',
    ),
    reported("const alias = globalThis.__oracleProbe;\n"),
  ],
});
