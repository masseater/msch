import { resolvedViteConfig as sharedConfig } from "@r_masseater/node-repo/vite-config";
import { Array as Arr, Effect, Option, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { forgetBuilt, lastBuilt } from "./built-config.ts";
import type { Expectations, FinalConfig } from "./config-sections.ts";
import { GIT_HOOKS } from "./repository-tasks.ts";

/** @hime5 msch.check-expectations.off-number Numeric severity by which a lint config turns a rule off. */
const OFF_NUMBER = 0;

/** @hime5 msch.check-expectations.off Every severity the printed lint config may use for a rule that does not run. */
const OFF: readonly unknown[] = ["off", "allow", OFF_NUMBER];

const taggedError = Schema.TaggedError;

/** @internal */
export class DisabledRulesConfigUnreadable extends taggedError<
  DisabledRulesConfigUnreadable,
  { readonly brand: unique symbol }
>()("DisabledRulesConfigUnreadable", { file: Schema.String, reason: Schema.String }) {}

/** @internal */
export const resolvedConfig = (
  file: string,
): Effect.Effect<FinalConfig, DisabledRulesConfigUnreadable> =>
  Effect.sync(forgetBuilt).pipe(
    Effect.andThen(
      Effect.tryPromise({
        try: (): Promise<FinalConfig> => sharedConfig(file),
        catch: (error) => DisabledRulesConfigUnreadable.make({ file, reason: String(error) }),
      }),
    ),
  );

const PrintedConfig = Schema.fromJsonString(
  Schema.Struct({ rules: Schema.Record(Schema.String, Schema.Unknown) }),
);

const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

const severityOf = (value: unknown): unknown =>
  pipe(
    Option.some(value),
    Option.filter(isList),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => value),
  );

const printedConfig = Effect.fn("printedConfig")(function* printedConfig(root: string) {
  const handle = yield* ChildProcess.make("vp", ["lint", "--print-config"], {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
  });
  const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  yield* handle.exitCode;
  return yield* Schema.decodeEffect(PrintedConfig)(text);
}, Effect.scoped);

const enabledRulesIn = Effect.fn("enabledRulesIn")(function* enabledRulesIn(root: string) {
  const printed = yield* printedConfig(root).pipe(Effect.option);
  return pipe(
    printed,
    Option.map(({ rules }) =>
      pipe(
        Rec.toEntries(rules),
        Arr.filter(([, value]) => !Arr.contains(OFF, severityOf(value))),
        Arr.map(([name]) => name),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
    (names): ReadonlySet<string> => new Set(names),
  );
});

/** @internal */
export const expectationsIn = Effect.fn("expectationsIn")(function* expectationsIn(root: string) {
  const enabledRules = yield* enabledRulesIn(root);
  const expected: Expectations = {
    enabledRules,
    gitHooks: GIT_HOOKS,
    built: lastBuilt(),
  };
  return expected;
});
