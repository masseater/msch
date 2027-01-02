import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, String as Str } from "effect";
import { constantFrom, integer, record } from "fast-check";

import { scopeOfName, withTrailingSlash } from "./registries.ts";

/** @hime5 msch.test.registries.runs */
const RUNS = 100;

/** @hime5 msch.test.registries.lowest */
const LOWEST = 0;

/** @hime5 msch.test.registries.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.registries.max-slashes */
const MAX_SLASHES = 4;

/** @hime5 msch.test.registries.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.registries.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.registries.scopes */
const SCOPES: readonly string[] = ["example", "acme", "tanstack"];

/** @hime5 msch.test.registries.names */
const NAMES: readonly string[] = ["tool", "msch", "kit"];

/** @hime5 msch.test.registries.bases */
const BASES: readonly string[] = ["https://registry.npmjs.org", "https://npm.pkg.github.com"];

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

oracleProperty({
  id: "msch.registries.scope-and-trailing-slash",
  owns: [
    "src/registries/registries.ts#scopeOfName",
    "src/registries/registries.ts#withTrailingSlash",
  ],
  law: {
    statement:
      "scopeOfName extracts @scope/ iff a package name is scoped, and withTrailingSlash normalizes any number of trailing slashes to exactly one slash idempotently.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated npm package names and registry URLs with 0..4 trailing slashes.",
  },
  histories: {
    arbitrary: record({
      scope: constantFrom(...SCOPES),
      name: constantFrom(...NAMES),
      base: constantFrom(...BASES),
      slashes: integer({ min: LOWEST, max: MAX_SLASHES }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    scoped: `@${plan.scope}/`,
    unscoped: "none",
    normalized: `${plan.base}/`,
    idempotent: `${plan.base}/`,
  }),
  driver: (plan, observe) => {
    const rawUrl = `${plan.base}${Str.repeat(plan.slashes)("/")}`;
    const normalized = withTrailingSlash(rawUrl);
    observe("result", {
      scoped: Option.getOrElse(scopeOfName(`@${plan.scope}/${plan.name}`), () => "none"),
      unscoped: Option.getOrElse(scopeOfName(plan.name), () => "none"),
      normalized,
      idempotent: withTrailingSlash(normalized),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "scope extraction and trailing slash normalization", expected),
});
