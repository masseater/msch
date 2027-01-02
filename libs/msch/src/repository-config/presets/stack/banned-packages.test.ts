import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, pipe } from "effect";
import { constantFrom, record } from "fast-check";

import { bannedWith } from "./banned-packages.ts";

/** @hime5 msch.test.banned-packages.runs */
const RUNS = 100;

/** @hime5 msch.test.banned-packages.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.banned-packages.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.banned-packages.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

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

/** @hime5 msch.test.banned-packages.stack */
const STACK: Readonly<Record<string, readonly string[]>> = {
  "deploy with Alchemy": ["wrangler", "miniflare"],
  "draw with Effect UI": ["react"],
};

/** @hime5 msch.test.banned-packages.replaced-reasons */
const REPLACED_REASONS = {
  miniflare: "deploy with Alchemy。miniflare の代わりに other を使う",
  react: "draw with Effect UI。react の代わりに other を使う",
} as const;

oracleProperty({
  id: "msch.banned-packages.reasons",
  owns: ["src/repository-config/presets/banned-packages.ts#bannedWith"],
  law: {
    statement:
      "bannedWith keeps every banned package under its reason, adding the package to use instead to the reason of a package that has one.",
    authority: AUTHORITY,
    limits: "Evaluated over one package with a replacement.",
  },
  histories: {
    arbitrary: record({
      replaced: constantFrom("miniflare" as const, "react" as const),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    ...pipe(
      STACK,
      Rec.map(Arr.filter((name) => name !== plan.replaced)),
      Rec.filter(Arr.isReadonlyArrayNonEmpty),
    ),
    [REPLACED_REASONS[plan.replaced]]: [plan.replaced],
  }),
  driver: (plan, observe) => {
    observe("result", bannedWith({ [plan.replaced]: "other" })(STACK));
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "banned packages with their reasons", expected),
});
