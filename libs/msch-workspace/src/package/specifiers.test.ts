import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, String as Str } from "effect";
import { constantFrom, record } from "fast-check";

import {
  entryOffsetIn,
  manifestOffsetIn,
  manifestSpecifiers,
  namedCatalogsOf,
} from "./specifiers.ts";

/** @hime5 msch.test.specifiers.runs */
const RUNS = 100;

/** @hime5 msch.test.specifiers.start */
const START = 0;

/** @hime5 msch.test.specifiers.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.specifiers.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.specifiers.authority */
const AUTHORITY = "libs/msch/src/package/specifiers.ts";

/** @hime5 msch.test.specifiers.sample-manifest */
const SAMPLE_MANIFEST = `{
  "name": "example",
  "nested": {
    "peerDependencies": {
      "effect": "^1.0.0"
    }
  },
  "dependencies": {
    "other": { "nested": true },
    "effect": "^2.0.0"
  },
  "peerDependencies": {
    "effect": "^3.0.0"
  }
}
`;

/** @hime5 msch.test.specifiers.peer-effect-offset */
const PEER_EFFECT_OFFSET = Option.getOrElse(
  Str.indexOf('"effect": "^3.0.0"')(SAMPLE_MANIFEST),
  () => START,
);

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.specifiers.offset-case */
type OffsetCase =
  | "top-level-peer"
  | "exact-specifier"
  | "missing-key"
  | "non-scalar-key"
  | "invalid-manifest"
  | "named-catalog";

/** @hime5 msch.test.specifiers.expected-by-case */
const EXPECTED_BY_CASE: Readonly<Record<OffsetCase, () => unknown>> = {
  "top-level-peer": () => PEER_EFFECT_OFFSET,
  "exact-specifier": () => PEER_EFFECT_OFFSET,
  "missing-key": () => START,
  "non-scalar-key": () => START,
  "invalid-manifest": () => [],
  "named-catalog": () => [["stack", { effect: "4.2.2" }]],
};

/** @hime5 msch.test.specifiers.actual-by-case */
const ACTUAL_BY_CASE: Readonly<Record<OffsetCase, () => unknown>> = {
  "top-level-peer": () => entryOffsetIn(SAMPLE_MANIFEST, Option.some("peerDependencies"))("effect"),
  "exact-specifier": () =>
    manifestOffsetIn(SAMPLE_MANIFEST)({ name: "effect", specifier: "^3.0.0" }),
  "missing-key": () => entryOffsetIn(SAMPLE_MANIFEST, Option.some("peerDependencies"))("absent"),
  "non-scalar-key": () => entryOffsetIn(SAMPLE_MANIFEST, Option.some("dependencies"))("other"),
  "invalid-manifest": () => manifestSpecifiers("{not json"),
  "named-catalog": () => namedCatalogsOf({ catalogs: { stack: { effect: "4.2.2" } } }),
};

oracleProperty({
  id: "msch.package.specifiers.ast-lookup",
  owns: [
    "src/package/specifiers.ts#entryOffsetIn",
    "src/package/specifiers.ts#manifestOffsetIn",
    "src/package/specifiers.ts#manifestSpecifiers",
    "src/package/specifiers.ts#namedCatalogsOf",
  ],
  law: {
    statement:
      "entryOffsetIn and manifestOffsetIn match only scalar pairs at top-level dependency sections (returning 0 when absent), manifestSpecifiers returns [] on invalid JSON, and namedCatalogsOf reads the catalogs section.",
    authority: AUTHORITY,
    limits: "Evaluated across all six lookup and fallback cases.",
  },
  histories: {
    arbitrary: record({
      kind: constantFrom<OffsetCase>(
        "top-level-peer",
        "exact-specifier",
        "missing-key",
        "non-scalar-key",
        "invalid-manifest",
        "named-catalog",
      ),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ kind }) => EXPECTED_BY_CASE[kind](),
  driver: ({ kind }, observe) => {
    observe("result", ACTUAL_BY_CASE[kind]());
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "result",
      "AST lookup matches expected offset or fallback",
      observedAt(observations, "result"),
      expected,
    ) ?? pass,
});
