import { Array as Arr, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { maySupportLegacyIn } from "./legacy-support.ts";
import { mayFallBackSilentlyIn } from "./silent-fallback.ts";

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

/** @hime5 msch.test.decision-selects.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.decision-selects.one-error */
const ONE_ERROR = 1;

const statementProbe = (select: (root: object) => boolean): Rule => ({
  meta: { type: "problem" },
  create: (context) => ({
    Program: ({ body }): void => {
      for (const statement of body) {
        if (select(statement)) {
          context.report({ node: statement, message: "asked" });
        }
      }
    },
  }),
});

const asked = (sources: readonly string[]): { readonly code: string; readonly errors: number }[] =>
  pipe(
    sources,
    Arr.map((code) => ({ code, errors: ONE_ERROR })),
  );

tester.run("no-silent-fallback select", statementProbe(mayFallBackSilentlyIn), {
  valid: [
    'export const a = pipe(read, Effect.catchTag("Missing", () => Effect.succeed([])));\n',
    "export const a = Effect.tryPromise({ try: load, catch: (cause) => new Broken({ cause }) });\n",
    "export const a = pipe(Effect.tryPromise(load), Effect.catch((error) => Effect.fail(error)));\n",
    "const load = Effect.tryPromise(fetchAll);\nexport const a = pipe(other, Effect.orElseSucceed(() => []));\n",
    "export const a = Effect.tryPromise({ try: load, catch: toError }).pipe(Effect.map(({ items }) => pipe(Option.fromUndefinedOr(items), Option.getOrElse(() => []))));\n",
    "const load = Effect.tryPromise(fetchAll);\nexport const a = pipe(load, Effect.map((found) => Option.getOrElse(Arr.head(found), () => null)));\n",
  ],
  invalid: asked([
    "export const a = pipe(Effect.tryPromise(load), Effect.orElseSucceed(() => []));\n",
    "export const a = pipe(Effect.try(load), Effect.option);\n",
    "export const a = pipe(value, Schema.decodeUnknownOption(User), Option.getOrElse(() => null));\n",
    "const decode = Schema.decodeUnknownOption(User);\nexport const a = (text) => Option.getOrElse(decode(text), () => ({}));\n",
    "export const a = pipe(Effect.fromOption(Schema.decodeOption(User)(text)), Effect.orElseSucceed(() => []));\n",
    "export const a = pipe(Effect.tryPromise(load), Effect.result, Effect.map((found) => Option.getOrElse(Result.getSuccess(found), () => [])));\n",
    "const load = Effect.tryPromise(fetchAll);\nexport const a = pipe(load, Effect.catch(() => Effect.succeedNone));\n",
  ]),
});

tester.run("no-legacy-support select", statementProbe(maySupportLegacyIn), {
  valid: [
    "export const a = (input) => input.name ?? fallback.name;\n",
    'import { migrateSettings } from "./legacy-settings.ts";\n',
    "export const household = (folder) => folder.gold && folder.silver;\n",
  ],
  invalid: asked([
    "export const read = (input) => input.name ?? input.title;\n",
    "export const migrateSettings = (input) => input;\n",
    "export const a = (input) => decode(input, LegacySettings);\n",
    "export const a = (oldName) => rename(oldName);\n",
  ]),
});
