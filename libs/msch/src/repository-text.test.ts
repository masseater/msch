import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { secretsOf, textlintOf } from "./repository-text.ts";
import type { Style } from "./repository-text.ts";

/** @hime5 msch.test.repository-text.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-text.one */
const ONE = 1;

/** @hime5 msch.test.repository-text.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.repository-text.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2373";

/** @hime5 msch.test.repository-text.preset */
const PRESET = "preset-ja-technical-writing";

/** @hime5 msch.test.repository-text.exempt-paths */
const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`;

/** @hime5 msch.test.repository-text.source-globs */
const SOURCE_GLOBS: readonly string[] = ["apps/zenn/articles/**/*.md", "docs/**/*.md", "**/*.ts"];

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
