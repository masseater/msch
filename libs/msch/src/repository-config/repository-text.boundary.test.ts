import { it } from "@effect/vitest";
import {
  sharedTextlintFilters,
  sharedTextlintPresets,
} from "@r_masseater/msch-oxlint/define-lint-preset";
import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelRule } from "@textlint/kernel";
import type { TextlintRuleModule } from "@textlint/types";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { createLinter } from "textlint";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";
import { expect } from "vite-plus/test";

import { TEXTLINT } from "#/repository-text/index.ts";

import { mergeConfig } from "./given-config.ts";

/** @hime5 msch.test.repository-text-boundary.zero */
const ZERO = 0;

/** @hime5 msch.test.repository-text-boundary.one */
const ONE = 1;

/** @hime5 msch.test.repository-text-boundary.preset */
const PRESET = "preset-ja-technical-writing";

/** @hime5 msch.test.repository-text-boundary.rules */
const RULES: readonly string[] = ["no-exclamation-question-mark", "ja-no-successive-word"];

/** @hime5 msch.test.repository-text-boundary.allowlist */
const ALLOWLIST = "allowlist";

/** @hime5 msch.test.repository-text-boundary.proper-nouns */
const PROPER_NOUNS: readonly string[] = ["□□□", "△△△"];

const ruleIn =
  (rules: Readonly<Record<string, TextlintRuleModule>>) =>
  (ruleId: string): readonly TextlintKernelRule[] =>
    pipe(
      Rec.get(rules, ruleId),
      Option.map((rule) => ({ ruleId, rule, options: true })),
      Option.toArray,
    );

const messagesIn = (
  text: string,
  properNouns: readonly string[] = [],
): Effect.Effect<readonly string[]> =>
  Effect.gen(function* lintedMessages() {
    const { textlint = {} } = mergeConfig(
      { textlint: TEXTLINT },
      { textlint: { filters: { [ALLOWLIST]: { allow: properNouns } } } },
    );
    const { rules } = yield* Rec.get(sharedTextlintPresets(), PRESET).pipe(
      Effect.fromOption,
      Effect.orDie,
    );
    const filter = yield* Rec.get(sharedTextlintFilters(), ALLOWLIST).pipe(
      Effect.fromOption,
      Effect.orDie,
    );
    const options = yield* pipe(
      Option.fromNullishOr(textlint.filters),
      Option.flatMap((filters) => Rec.get(filters, ALLOWLIST)),
      Effect.fromOption,
      Effect.orDie,
    );
    const builtIn = yield* Effect.promise(loadBuiltinPlugins);
    const kernelRules = pipe(RULES, Arr.flatMap(ruleIn(rules)));
    const linter = createLinter({
      descriptor: new TextlintKernelDescriptor({
        rules: [...kernelRules],
        filterRules: [{ ruleId: ALLOWLIST, rule: filter, options }],
        plugins: builtIn.toKernelOptions().plugins ?? [],
      }),
    });
    const result = yield* Effect.promise(() => linter.lintText(text, "doc.md"));
    return pipe(
      result.messages,
      Arr.map((message) => message.message),
    );
  });

it.effect(
  "textlint allowlist filters leave Japanese quotes, :::speaker containers, and configured proper nouns untouched",
  () =>
    Effect.gen(function* quotationAndProperNounFilters() {
      const hasQuestion = Str.includes("？");
      const quoteMessages = yield* messagesIn(
        "説明は「好きです！「意味」だけ？」と書く。『創造！』も同じ。これは何？\n",
      );
      const speakerMessages = yield* messagesIn(":::speaker\nこれは何？\n:::\n\n本文は何？\n");

      expect(quoteMessages).toHaveLength(ONE);
      expect(pipe(quoteMessages, Arr.every(hasQuestion))).toBe(true);
      expect(speakerMessages).toHaveLength(ONE);
      expect(pipe(speakerMessages, Arr.every(hasQuestion))).toBe(true);

      for (const noun of PROPER_NOUNS) {
        const nounMessages = yield* messagesIn(`担当は ${noun} の人だ。\n`, [noun]);

        expect(nounMessages).toHaveLength(ZERO);
      }
    }),
);
