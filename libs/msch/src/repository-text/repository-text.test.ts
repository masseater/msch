import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { SECRETS, textlintGiven } from "./repository-text.ts";

/** @hime5 msch.test.repository-text.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-text.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.repository-text.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.repository-text.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2373";

/** @hime5 msch.test.repository-text.preset */
const PRESET = "preset-ja-technical-writing";

/** @hime5 msch.test.repository-text.exempt-paths */
const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor|patches/crates)/`;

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

/** @hime5 msch.test.repository-text.desumasu */
const DESUMASU = "ですます";

const preferredStyleFor = (desumasu: boolean): string => {
  if (desumasu) {
    return DESUMASU;
  }
  return "である";
};

const styleRulesFor = (
  desumasu: boolean,
): NonNullable<Parameters<typeof textlintGiven>[0]["rules"]> => {
  if (desumasu) {
    return { [PRESET]: { "no-mix-dearu-desumasu": { preferInBody: DESUMASU } } };
  }
  return {};
};

const preferInBodyOf = (config: ReturnType<typeof textlintGiven>): string =>
  pipe(
    Option.fromNullishOr(config.sources),
    Option.flatMap(Arr.head),
    Option.flatMap(({ rules }) => Option.fromNullishOr(rules)),
    Option.flatMap((rules) => Rec.get(rules, PRESET)),
    Option.flatMap((preset) => {
      if (Predicate.isObject(preset) && "no-mix-dearu-desumasu" in preset) {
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
  owns: [
    "src/repository-text/repository-text.ts#textlintGiven",
    "src/repository-text/repository-text.ts#SECRETS",
  ],
  law: {
    statement:
      "textlintGiven isolates each configured source into ignores and lays its rules over those of msch, so that a source without a style keeps である and the other settings of the preset stay, and SECRETS exempts only fixtures, upstream, hooks/vendor, and patches/crates.",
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
    keepsNodeTypesFilter: true,
    secretsExemptMatch: true,
  }),
  driver: (plan, observe) => {
    const config = textlintGiven({
      sources: [{ files: [plan.glob], plugins: {}, rules: styleRulesFor(plan.desumasu) }],
    });
    const filter = SECRETS.filter ?? "";
    observe("result", {
      globIgnoredInDefault: Arr.contains(config.ignores ?? [], plan.glob),
      preferredStyle: preferInBodyOf(config),
      keepsNodeTypesFilter: pipe(
        config.sources ?? [],
        Arr.every(({ filters }) => Rec.has(filters ?? {}, "node-types")),
      ),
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
