import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelRule } from "@textlint/kernel";
import type { TextlintRuleModule } from "@textlint/types";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";
import { createLinter } from "textlint";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";

import { textlintFilters, textlintPresets } from "#/define-lint-preset/index.ts";

import { secretsOf, textlintOf } from "./repository-text.ts";
import type { Style } from "./repository-text.ts";

/** @hime5 msch.test.repository-text.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-text.zero */
const ZERO = 0;

/** @hime5 msch.test.repository-text.one */
const ONE = 1;

/** @hime5 msch.test.repository-text.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.repository-text.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-text.preset */
const PRESET = "preset-ja-technical-writing";

/** @hime5 msch.test.repository-text.rules */
const RULES: readonly string[] = ["no-exclamation-question-mark", "ja-no-successive-word"];

/** @hime5 msch.test.repository-text.allowlist */
const ALLOWLIST = "allowlist";

/** @hime5 msch.test.repository-text.exempt-paths */
const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`;

/** @hime5 msch.test.repository-text.source-globs */
const SOURCE_GLOBS: readonly string[] = ["apps/zenn/articles/**/*.md", "docs/**/*.md", "**/*.ts"];

/** @hime5 msch.test.repository-text.proper-nouns */
const PROPER_NOUNS: readonly string[] = ["□□□", "△△△"];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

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
    const { rules } = yield* Rec.get(textlintPresets, PRESET).pipe(Effect.fromOption, Effect.orDie);
    const filter = yield* Rec.get(textlintFilters, ALLOWLIST).pipe(Effect.fromOption, Effect.orDie);
    const options = yield* pipe(
      Option.fromNullishOr(textlintOf({ properNouns }).filters),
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

const preferredStyleFor = (desumasu: boolean): Style => {
  if (desumasu) {
    return "ですます";
  }
  return "である";
};

const preferInBodyOf = (config: ReturnType<typeof textlintOf>): string =>
  pipe(
    Option.fromNullishOr(config.sources),
    Option.flatMap(Arr.head),
    Option.flatMap(({ rules }) => Option.fromNullishOr(rules)),
    Option.flatMap((rules) => Rec.get(rules, PRESET)),
    Option.flatMap((preset) => {
      if (typeof preset === "object" && "no-mix-dearu-desumasu" in preset) {
        return Option.fromNullishOr(preset["no-mix-dearu-desumasu"]);
      }
      return Option.none();
    }),
    Option.flatMap((mix) => {
      if (
        typeof mix === "object" &&
        "preferInBody" in mix &&
        typeof mix.preferInBody === "string"
      ) {
        return Option.some(mix.preferInBody);
      }
      return Option.none();
    }),
    Option.getOrElse(() => ""),
  );

const checkQuotations = Effect.fn("checkQuotations")(function* checkQuotations(noun: string) {
  const quoteMessages = yield* messagesIn(
    "説明は「好きです！「意味」だけ？」と書く。『創造！』も同じ。これは何？\n",
  );
  const speakerMessages = yield* messagesIn(":::speaker\nこれは何？\n:::\n\n本文は何？\n");
  const nounMessages = yield* messagesIn(`担当は ${noun} の人だ。\n`, [noun]);
  const hasQuestion = Str.includes("？");
  return {
    quoteOnlyFlagsOutside:
      quoteMessages.length === ONE && pipe(quoteMessages, Arr.every(hasQuestion)),
    speakerOnlyFlagsOutside:
      speakerMessages.length === ONE && pipe(speakerMessages, Arr.every(hasQuestion)),
    properNounAllowed: nounMessages.length === ZERO,
  };
});

oracleProperty({
  id: "msch.repository-text.config-and-secrets",
  owns: ["src/repository-text.ts#textlintOf", "src/repository-text.ts#secretsOf"],
  law: {
    statement:
      "textlintOf isolates each configured source into ignores, applies its style (defaulting to である), enables BlockQuote node-types filter and ellipsis allowance, and secretsOf exempts only fixtures, upstream, and hooks/vendor.",
    authority: AUTHORITY,
    limits: "Evaluated over generated source globs and style choices.",
  },
  histories: {
    arbitrary: record({
      glob: constantFrom(...SOURCE_GLOBS),
      desumasu: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    globIgnoredInDefault: true,
    preferredStyle: preferredStyleFor(plan.desumasu),
    hasNodeTypesFilter: true,
    secretsExemptMatch: true,
  }),
  driver: (plan, observe) => {
    const config = textlintOf({
      sources: [{ files: [plan.glob], plugins: {}, style: preferredStyleFor(plan.desumasu) }],
    });
    const filter = secretsOf().filter ?? "";
    observe("result", {
      globIgnoredInDefault: Arr.contains(config.ignores ?? [], plan.glob),
      preferredStyle: preferInBodyOf(config),
      hasNodeTypesFilter: Rec.has(config.filterModules ?? {}, "node-types"),
      secretsExemptMatch: Str.includes(`matchesAny(attributes["path"], [\`${EXEMPT_PATHS}\`])`)(
        filter,
      ),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "textlint source isolation, style defaults, and secrets filter",
      expected,
    ),
});

oracleProperty({
  id: "msch.repository-text.quotation-and-proper-noun-filters",
  owns: ["src/repository-text.ts#textlintOf"],
  law: {
    statement:
      "textlint allowlist filters leave text inside Japanese quotes (「」/『』), :::speaker containers, and configured proper nouns untouched while still flagging unquoted prose outside them.",
    authority: AUTHORITY,
    limits: "Evaluated with textlint kernel over generated proper nouns.",
  },
  histories: {
    enumerated: PROPER_NOUNS,
  },
  model: () => ({
    quoteOnlyFlagsOutside: true,
    speakerOnlyFlagsOutside: true,
    properNounAllowed: true,
  }),
  driver: (noun, observe) =>
    Effect.runPromise(
      checkQuotations(noun).pipe(
        Effect.flatMap((result) =>
          Effect.sync(() => {
            observe("result", result);
          }),
        ),
      ),
    ),
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "textlint quotation, speaker container, and proper noun filtering",
      expected,
    ),
});
