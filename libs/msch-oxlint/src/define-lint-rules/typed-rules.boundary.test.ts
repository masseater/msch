import { Array as Arr, Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/** @hime5 msch.test.typed-rules.fixtures */
const FIXTURES = new URL("./fixtures/effect-types/", import.meta.url).pathname;

/** @hime5 msch.test.typed-rules.file */
const FILE = `${FIXTURES}file.ts`;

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

/** @hime5 msch.test.typed-rules.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.typed-rules.cases */
interface Cases {
  readonly valid: Readonly<Record<string, string>>;
  readonly invalid: Readonly<
    Record<string, { readonly code: string; readonly messageIds: readonly string[] }>
  >;
}

const runTyped = (name: string, { valid, invalid }: Cases): void => {
  tester.run(
    name,
    pipe(
      Record.get(mschLintPlugin.rules, name),
      Option.getOrThrowWith(() => new Error(`rule ${name} is missing`)),
    ),
    {
      valid: pipe(
        Record.toEntries(valid),
        Arr.map(([title, code]) => ({ name: title, code, filename: FILE })),
      ),
      invalid: pipe(
        Record.toEntries(invalid),
        Arr.map(([title, { code, messageIds }]) => ({
          name: title,
          code,
          filename: FILE,
          errors: pipe(
            messageIds,
            Arr.map((messageId) => ({ messageId })),
          ),
        })),
      ),
    },
  );
};

/** @hime5 msch.test.selective-error-recovery.declarations */
const RECOVERY_DECLARATIONS = `import { Cause, Data, Effect, Option, pipe } from "effect";
import type { PlatformError } from "effect/PlatformError";
class Missing extends Data.TaggedError("Missing")<{ readonly path: string }> {}
class Broken extends Data.TaggedError("Broken")<{ readonly path: string }> {}
declare const one: Effect.Effect<string, Missing>;
declare const two: Effect.Effect<string, Missing | Broken>;
declare const platform: Effect.Effect<string, PlatformError>;
declare const plain: Effect.Effect<string, string | number>;
`;

const recoverySource = (code: string): string => `${RECOVERY_DECLARATIONS}${code}\n`;

const recoveryRejected = (
  code: string,
): { readonly code: string; readonly messageIds: string[] } => ({
  code: recoverySource(code),
  messageIds: ["severalFailures"],
});

runTyped("selective-error-recovery", {
  valid: {
    "one failure": recoverySource('export const a = pipe(one, Effect.orElseSucceed(() => ""));'),
    "failures that are not errors": recoverySource("export const a = pipe(plain, Effect.option);"),
    "recovery by tag": recoverySource(
      'export const a = pipe(two, Effect.catchTag("Missing", () => Effect.succeed("")));',
    ),
    "recovery by several tags": recoverySource(
      'export const a = pipe(two, Effect.catchTag(["Missing", "Broken"], () => Effect.succeed("")));',
    ),
    "recovery by the reason inside an error": recoverySource(
      'export const a = pipe(platform, Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));',
    ),
    "a handler that reads the failure": recoverySource(
      "export const a = pipe(two, Effect.catch((error) => Effect.succeed(error.path)));",
    ),
    "a handler that fails again": recoverySource(
      'export const a = pipe(two, Effect.catch(() => Effect.fail(new Missing({ path: "" }))));',
    ),
    "a failure written to the log": recoverySource(
      'export const a = Effect.ignore(two, { log: "Warn" });',
    ),
    "a failure tapped before": recoverySource(
      'export const a = pipe(two, Effect.tapError(Effect.logWarning), Effect.orElseSucceed(() => ""));',
    ),
    "a finalizer": recoverySource(
      "export const a = Effect.addFinalizer(() => pipe(two, Effect.ignore));\nexport const b = pipe(one, Effect.ensuring(Effect.ignoreCause(two)));",
    ),
    "a release": recoverySource(
      "export const a = Effect.acquireRelease(one, () => Effect.ignore(two));",
    ),
    "a generic failure": recoverySource(
      "export const a = <A, E>(effect: Effect.Effect<A, E>) => pipe(effect, Effect.option);",
    ),
  },
  invalid: {
    "several tags to a default": recoveryRejected(
      'export const a = pipe(two, Effect.orElseSucceed(() => ""));',
    ),
    "several tags to an option": recoveryRejected("export const a = pipe(two, Effect.option);"),
    "several tags ignored": recoveryRejected("export const a = Effect.ignore(two);"),
    "several tags ignored without a log": recoveryRejected(
      "export const a = Effect.ignore(two, { log: false });",
    ),
    "the cause of several tags ignored": recoveryRejected(
      "export const a = pipe(two, Effect.ignoreCause);",
    ),
    "every reason of a platform error": recoveryRejected(
      'export const a = pipe(platform, Effect.orElseSucceed(() => ""));',
    ),
    "every reason of one tag": recoveryRejected(
      'export const a = pipe(platform, Effect.catchTag("PlatformError", () => Effect.succeed("")));',
    ),
    "several tags of which one has several reasons": recoveryRejected(
      'export const a = pipe(platform, Effect.catchTag(["Missing", "PlatformError"], () => Effect.succeed("")));',
    ),
    "a handler that does not read the failure": recoveryRejected(
      'export const a = pipe(two, Effect.catch(() => Effect.succeed("")));',
    ),
    "a handler that does not read the cause": recoveryRejected(
      'export const a = pipe(two, Effect.catchCause(() => Effect.succeed("")));',
    ),
    "a step of a traced function": recoveryRejected(
      "export const a = Effect.fn(function* () { return yield* two; }, Effect.option);",
    ),
  },
});

/** @hime5 msch.test.no-type-erasure.declarations */
const ERASURE_DECLARATIONS = `import { Effect, Option, Schema, pipe } from "effect";
interface User { readonly name: string; readonly age: number }
declare const user: User;
declare const json: unknown;
declare const headers: Record<string, string>;
declare const users: Effect.Effect<User, Error>;
`;

const erasureSource = (code: string): string => `${ERASURE_DECLARATIONS}${code}\n`;

const erasureRejected = (
  messageId: string,
  code: string,
): { readonly code: string; readonly messageIds: string[] } => ({
  code: erasureSource(code),
  messageIds: [messageId],
});

runTyped("no-type-erasure", {
  valid: {
    "a known return type": erasureSource("export const a = (): User => user;"),
    "a value nobody has read yet": erasureSource("export const a = (): unknown => json;"),
    "a dictionary that is one": erasureSource(
      "export const a = (): Record<string, string> => headers;",
    ),
    "a decoder that takes unknown": erasureSource(
      "const isUser = Schema.is(Schema.Struct({ name: Schema.String }));\nconst decode = (value: unknown): boolean => isUser(value);\nexport const a = decode(user);",
    ),
    "a predicate over unknown": erasureSource(
      'const isText = (value: unknown): value is string => typeof value === "string";\nexport const a = isText(user.name);',
    ),
    "a dictionary looked up by a computed key": erasureSource(
      "const ages: Readonly<Record<string, number>> = { one: 1, two: 2 };\nexport const a = (key: string): Option.Option<number> => Option.fromNullishOr(ages[key]);",
    ),
    "a copy made to walk the keys of a value": erasureSource(
      "const fields: Readonly<Record<string, unknown>> = { ...user };\nexport const a = Object.keys(fields);",
    ),
    "a return that the caller demands": erasureSource(
      "const each = (run: () => unknown): void => { run(); };\neach((): unknown => user);",
    ),
    "one unread value among the returned ones": erasureSource(
      "export const a = (known: boolean): unknown => { if (known) { return user; } return json; };",
    ),
    "a local that later holds an unread value": erasureSource(
      "let last: unknown = user;\nexport const a = (next: unknown): boolean => { const same = last === next; last = next; return same; };",
    ),
    "a parameter used as a whole": erasureSource(
      "const keys = (value: object): readonly string[] => Object.keys(value);\nexport const a = keys(user);",
    ),
  },
  invalid: {
    "a known return written as unknown": erasureRejected(
      "widened",
      "export const a = (): unknown => user;",
    ),
    "a known return written as a dictionary": erasureRejected(
      "widened",
      "export const a = (): Record<string, unknown> => ({ name: user.name });",
    ),
    "the success of an effect": erasureRejected(
      "widened",
      "export const a = (): Effect.Effect<unknown, Error> => users;",
    ),
    "a local written as unknown": erasureRejected("widened", "export const a: unknown = user;"),
    "a local that later holds another known value": erasureRejected(
      "widened",
      "let last: unknown = user;\nexport const a = (): void => { last = user.name; };\nexport const b = (): boolean => last === user;",
    ),
    "a parameter that reads fields by name": erasureRejected(
      "argument",
      'const nameOf = (value: object): unknown => Reflect.get(value, "name");\nexport const a = nameOf(user);',
    ),
    "an alias of unknown": erasureRejected(
      "alias",
      "type Payload = unknown;\nexport const a = (payload: Payload): boolean => payload === user;",
    ),
  },
});
