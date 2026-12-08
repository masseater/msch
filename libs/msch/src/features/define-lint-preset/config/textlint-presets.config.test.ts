import { TextlintKernelDescriptor } from "@textlint/kernel";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import { createLinter } from "textlint";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";
import { describe, expect, it } from "vite-plus/test";

import { textlintPresets } from "./textlint-presets.config.ts";

/**
 * textlint rule that the case runs.
 * @hime5 msch.textlint-presets.test.rule
 */
const RULE = "no-exclamation-question-mark";

/** Runs one rule of the Japanese technical writing preset on a text and returns its messages. */
const messagesIn = (text: string): Effect.Effect<readonly string[]> =>
  Effect.gen(function* lintedMessages() {
    const rule = yield* pipe(
      Rec.get(textlintPresets, "preset-ja-technical-writing"),
      Option.flatMap(({ rules }) => Rec.get(rules, RULE)),
      Effect.fromOption,
      Effect.orDie,
    );
    const builtIn = yield* Effect.promise(loadBuiltinPlugins);
    const linter = createLinter({
      descriptor: new TextlintKernelDescriptor({
        rules: [{ ruleId: RULE, rule, options: true }],
        filterRules: [],
        plugins: builtIn.toKernelOptions().plugins ?? [],
      }),
    });
    const result = yield* Effect.promise(() => linter.lintText(text, "doc.md"));
    return pipe(
      result.messages,
      Arr.map((message) => message.message),
    );
  });

/** Runs an Effect that yields a value and asserts on that value inside a test. */
const check = <Value>(found: Effect.Effect<Value>, assert: (value: Value) => void): Promise<void> =>
  Effect.runPromise(found.pipe(Effect.map(assert)));

describe("Japanese text presets", () => {
  it("do not report text that has no Japanese in a Japanese document", () =>
    check(messagesIn("日本語の段落を書く。\n\nIs it fast?\n"), (messages) => {
      expect(messages).toStrictEqual([]);
    }));

  it("do not report an English paragraph that names a few Japanese words", () =>
    check(
      messagesIn(
        "日本語の段落を書く。\n\nTake from 優先 first, and touch 後回し only when it is empty?\n",
      ),
      (messages) => {
        expect(messages).toStrictEqual([]);
      },
    ));

  it("still report Japanese text that names English words", () =>
    check(
      messagesIn("日本語の段落を書く。\n\nClaude Code の plugin eval は何を測るのか?\n"),
      (messages) => {
        expect(messages).toStrictEqual([expect.stringContaining("?")]);
      },
    ));

  it("still report Japanese text", () =>
    check(messagesIn("日本語の段落を書く。\n\nこれは何?\n"), (messages) => {
      expect(messages).toStrictEqual([expect.stringContaining("?")]);
    }));
});
