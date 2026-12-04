import { Array as Arr, Effect, Option, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { MARKDOWN_IGNORES, MARKDOWN_RULES } from "#/features/define-lint-preset/index.ts";
import { fu4Of } from "#/features/guard-workflows/index.ts";

import type { Expectations } from "./config-sections.ts";
import { COMMIT_LINT, FORMAT, STAGED } from "./repository-config.ts";
import {
  CI_TASKS,
  GIT_HOOKS,
  MSCH_TASK_COMMANDS,
  MSCH_VERIFY_COMMANDS,
} from "./repository-tasks.ts";
import { TEXT_IGNORES, builtTextRuleNames, secretsOf } from "./repository-text.ts";

const OFF_NUMBER = 0;
const OFF: readonly unknown[] = ["off", "allow", OFF_NUMBER];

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
    text: { ignores: TEXT_IGNORES, builtRuleNames: builtTextRuleNames },
    markdown: { ignores: MARKDOWN_IGNORES, rules: MARKDOWN_RULES },
    tasks: MSCH_TASK_COMMANDS,
    verifyTasks: Rec.keys(MSCH_VERIFY_COMMANDS),
    ciTasks: CI_TASKS,
    secrets: secretsOf(),
    fixed: { commitlint: COMMIT_LINT, fu4: fu4Of(), staged: STAGED, fmt: FORMAT },
    gitHooks: GIT_HOOKS,
  };
  return expected;
});
