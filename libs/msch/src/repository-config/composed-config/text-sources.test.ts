import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { TEXTLINT } from "#/repository-text/index.ts";

import { sourcesPrepared } from "./text-sources.ts";

/** @hime5 msch.test.text-sources.runs */
const RUNS = 100;

/** @hime5 msch.test.text-sources.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.text-sources.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.text-sources.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2373";

/** @hime5 msch.test.text-sources.preset */
const PRESET = "preset-ja-technical-writing";

/** @hime5 msch.test.text-sources.source-globs */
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

/** @hime5 msch.test.text-sources.desumasu */
const DESUMASU = "ですます";

const preferredStyleFor = (desumasu: boolean): string => {
  if (desumasu) {
    return DESUMASU;
  }
  return "である";
};

const styleRulesFor = (
  desumasu: boolean,
): NonNullable<Parameters<typeof sourcesPrepared>[0]["rules"]> => {
  if (desumasu) {
    return { [PRESET]: { "no-mix-dearu-desumasu": { preferInBody: DESUMASU } } };
  }
  return {};
};

const preferInBodyOf = (config: ReturnType<typeof sourcesPrepared>): string =>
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
  id: "msch.text-sources.prepared",
  owns: ["src/repository-config/composed-config/text-sources.ts#sourcesPrepared"],
  law: {
    statement:
      "sourcesPrepared isolates each configured source into ignores and lays its rules over those of msch, so that a source without a style keeps である and the other settings of the preset stay.",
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
  }),
  driver: (plan, observe) => {
    const config = sourcesPrepared({
      ...TEXTLINT,
      sources: [{ files: [plan.glob], plugins: {}, rules: styleRulesFor(plan.desumasu) }],
    });
    observe("result", {
      globIgnoredInDefault: Arr.contains(config.ignores ?? [], plan.glob),
      preferredStyle: preferInBodyOf(config),
      keepsNodeTypesFilter: pipe(
        config.sources ?? [],
        Arr.every(({ filters }) => Rec.has(filters ?? {}, "node-types")),
      ),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "textlint source isolation and style defaults", expected),
});
