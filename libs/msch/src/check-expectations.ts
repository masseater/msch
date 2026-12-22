import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { forgetBuilt, lastBuilt, lastRepeats } from "./built-config.ts";
import type { Expectations, FinalConfig } from "./config-sections.ts";
import { GIT_HOOKS } from "./git-hooks.ts";
import { viteConfigOf } from "./vite-config.ts";
import type { ViteConfigUnreadable } from "./vite-config.ts";

/** @hime5 msch.check-expectations.off-number */
const OFF_NUMBER = 0;

/** @hime5 msch.check-expectations.off */
const OFF: readonly unknown[] = ["off", "allow", OFF_NUMBER];

/** @internal */
export const resolvedConfig = (
  file: string,
): Effect.Effect<FinalConfig, ViteConfigUnreadable, RepositoryFiles> =>
  Effect.sync(forgetBuilt).pipe(Effect.andThen(viteConfigOf(file)));

/** @hime5 msch.check-expectations.printed-config */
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

const printedConfig = Effect.fn(function* printedConfig(root: string) {
  const handle = yield* ChildProcess.make("vp", ["lint", "--print-config"], {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
  });
  const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  yield* handle.exitCode;
  return yield* Schema.decodeEffect(PrintedConfig)(text);
}, Effect.scoped);

const enabledRulesIn = Effect.fn(function* enabledRulesIn(root: string) {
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
export const expectationsIn = Effect.fn(function* expectationsIn(root: string) {
  const enabledRules = yield* enabledRulesIn(root);
  const expected: Expectations = {
    enabledRules,
    gitHooks: GIT_HOOKS,
    built: lastBuilt(),
    fallowRepeats: lastRepeats(),
  };
  return expected;
});
