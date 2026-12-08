import { resolvedViteConfig as sharedConfig } from "@r_masseater/node-repo/vite-config";
import { Array as Arr, Effect, Option, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { forgetBuilt, lastBuilt } from "./built-config.ts";
import type { Expectations, FinalConfig } from "./config-sections.ts";
import { GIT_HOOKS } from "./repository-tasks.ts";

/**
 * Numeric severity by which a lint config turns a rule off.
 * @hime5 msch.check-expectations.off-number
 */
const OFF_NUMBER = 0;

/**
 * Every severity the printed lint config may use for a rule that does not run.
 * @hime5 msch.check-expectations.off
 */
const OFF: readonly unknown[] = ["off", "allow", OFF_NUMBER];

/**
 * Base for the errors of this module, kept under its own name for the tagged error lint convention.
 */
const taggedError = Schema.TaggedError;

/** @internal */
export class DisabledRulesConfigUnreadable extends taggedError<
  DisabledRulesConfigUnreadable,
  { readonly brand: unique symbol }
>()("DisabledRulesConfigUnreadable", { file: Schema.String, reason: Schema.String }) {}

/**
 * Loads the repository's final Vite config afresh, failing with a readable error when it cannot be
 * loaded.
 * @internal
 */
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

/** Decoder of the JSON that the linter prints for its resolved config, keeping only the rules. */
const PrintedConfig = Schema.fromJsonString(
  Schema.Struct({ rules: Schema.Record(Schema.String, Schema.Unknown) }),
);

/** Tells whether a rule setting is an array of severity and options. */
const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

/** Severity of a rule setting, whether written alone or first in an array with options. */
const severityOf = (value: unknown): unknown =>
  pipe(
    Option.some(value),
    Option.filter(isList),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => value),
  );

/** Asks the linter for the config it resolves in a repository and decodes the rules from it. */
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

/**
 * Names of the lint rules that run in a repository, or none when the linter cannot print its
 * config.
 */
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

/**
 * Gathers what the checks expect of a repository: the rules that run, the git hooks and the config
 * last built.
 * @internal
 */
export const expectationsIn = Effect.fn("expectationsIn")(function* expectationsIn(root: string) {
  const enabledRules = yield* enabledRulesIn(root);
  const expected: Expectations = {
    enabledRules,
    gitHooks: GIT_HOOKS,
    built: lastBuilt(),
  };
  return expected;
});
