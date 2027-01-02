import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { array, constantFrom, integer, record, uniqueArray } from "fast-check";

import { isInShard } from "./shard.ts";

/** @hime5 msch.test.stable-shards.runs */
const RUNS = 200;

/** @hime5 msch.test.stable-shards.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.stable-shards.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.stable-shards.count-start */
const COUNT_START = 1;

/** @hime5 msch.test.stable-shards.equal-weight */
const EQUAL_WEIGHT = 1;

/** @hime5 msch.test.stable-shards.most-shards */
const MOST_SHARDS = 9;

/** @hime5 msch.test.stable-shards.most-files */
const MOST_FILES = 40;

/** @hime5 msch.test.stable-shards.longest-path */
const LONGEST_PATH = 6;

/** @hime5 msch.test.stable-shards.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.stable-shards.path */
const path = array(constantFrom("libs", "apps", "src", "a", "b", "表", "x-y", "1"), {
  minLength: AT_LEAST,
  maxLength: LONGEST_PATH,
}).map((segments) => `${Arr.join(segments, "/")}.test.ts`);

const holdersOf = (file: string, count: number): number =>
  pipe(
    Arr.range(COUNT_START, count),
    Arr.filter((index) => isInShard({ index, count }, file)),
  ).length;

oracleProperty({
  id: "msch.stable-shards.one-shard-each",
  owns: ["src/stable-shards/shard.ts#isInShard"],
  law: {
    statement:
      "For any test file and any number of shards, exactly one shard holds the file, whatever other files are selected.",
    authority:
      "the 2026-12-25 finding that Vitest splits the files it selected, so a shard that skips what passed leaves out a broken file of another shard",
    limits: "Evaluated on up to 40 repository-relative paths and up to 9 shards.",
  },
  histories: {
    arbitrary: record({
      files: uniqueArray(path, { minLength: AT_LEAST, maxLength: MOST_FILES }),
      count: integer({ min: AT_LEAST, max: MOST_SHARDS }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ files }) =>
    pipe(
      files,
      Arr.map(() => EQUAL_WEIGHT),
    ),
  driver: ({ files, count }, observe) => {
    observe(
      "holders",
      pipe(
        files,
        Arr.map((file) => holdersOf(file, count)),
      ),
    );
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "holders",
      "one shard holds each file",
      observedAt(observations, "holders"),
      expected,
    ) ?? pass,
});
