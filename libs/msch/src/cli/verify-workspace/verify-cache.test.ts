import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Schema, pipe } from "effect";
import { array, constantFrom, record, string } from "fast-check";

import { isLockedOut, reportOf } from "./verify-cache.ts";
import type { CacheReport } from "./verify-cache.ts";

/** @hime5 msch.test.verify-cache.runs */
const RUNS = 100;

/** @hime5 msch.test.verify-cache.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.verify-cache.json */
const Json = Schema.fromJsonString(Schema.Unknown);

/** @hime5 msch.test.verify-cache.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.verify-cache.authority */
const AUTHORITY = "libs/msch/AGENTS.md and the output of vp run --dry-run --json";

/** @hime5 msch.test.verify-cache.statuses */
const STATUSES = ["hit", "changed", "noBaseline", "disabled", "unknown"] as const;

/** @hime5 msch.test.verify-cache.lock-failures */
const LOCK_FAILURES = [
  "Failed to initialize cache: database is locked",
  "✗ Cache lookup failed: database is locked: Error code 5: database is locked",
  "✗ Cache update failed: database is locked: Error code 5: database is locked",
] as const;

/** @hime5 msch.test.verify-cache.other-failures */
const OTHER_FAILURES = [
  "SqliteError: database is locked",
  "Failed to initialize cache: disk I/O error",
  "expected 'Cache lookup failed: database is locked'",
] as const;

/** @hime5 msch.test.verify-cache.change */
interface Change {
  readonly kind: string;
  readonly path: string;
  readonly change: string;
}

/** @hime5 msch.test.verify-cache.step */
interface Step {
  readonly status: (typeof STATUSES)[number];
  readonly changes: readonly Change[];
}

/** @hime5 msch.test.verify-cache.change-arb */
const changeArb = record({ kind: constantFrom("file", "env"), path: string(), change: string() });

/** @hime5 msch.test.verify-cache.other-lines-arb */
const otherLinesArb = array(constantFrom(...OTHER_FAILURES), { maxLength: 2 });

/** @hime5 msch.test.verify-cache.locked-lines-arb */
const lockedLinesArb = array(constantFrom(...LOCK_FAILURES), { maxLength: 1 });

/** @hime5 msch.test.verify-cache.step-arb */
const stepArb = record({
  status: constantFrom(...STATUSES),
  changes: array(changeArb, { maxLength: 3 }),
});

const jsonText = (value: unknown): string =>
  Option.getOrElse(Schema.encodeOption(Json)(value), () => "");

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const stepJson = ({ status, changes }: Step): unknown => {
  if (Arr.isReadonlyArrayEmpty(changes)) {
    return { cache: { status } };
  }
  return { cache: { status, changes } };
};

const planText = (steps: readonly Step[]): string =>
  jsonText({ plan: { task: { steps: pipe(steps, Arr.map(stepJson)) } } });

const expectedOf = (steps: readonly Step[]): CacheReport => {
  if (Arr.isReadonlyArrayEmpty(steps)) {
    return { kind: "none" };
  }
  return pipe(
    Arr.findFirst(steps, ({ status }) => status !== "hit"),
    Option.match({
      onNone: (): CacheReport => ({ kind: "hit" }),
      onSome: ({ status, changes }): CacheReport => ({
        kind: "not-hit",
        status,
        reason: pipe(
          Arr.head(changes),
          Option.map(jsonText),
          Option.getOrElse(() => ""),
        ),
      }),
    }),
  );
};

const checkReport = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

oracleProperty({
  id: "msch.verify-cache.report",
  owns: ["src/cli/verify-workspace/verify-cache.ts#reportOf"],
  law: {
    statement:
      "reportOf names a task hit when every step of its dry-run plan is a cache hit, none when no step has a cache, and otherwise the status of the first step that is not a hit together with the first change that step lists, so that the launched span says why a task ran again.",
    authority: AUTHORITY,
    limits: "Evaluated on generated plans of up to five steps with up to three changes each.",
  },
  histories: {
    arbitrary: record({ steps: array(stepArb, { maxLength: 5 }) }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ steps }) => expectedOf(steps),
  driver: ({ steps }, observe) => {
    observe("result", reportOf(planText(steps)));
  },
  check: (_plan, observations, expected) =>
    checkReport(observations, "dry-run plan to cache report", expected),
});

oracleProperty({
  id: "msch.verify-cache.unreadable",
  owns: ["src/cli/verify-workspace/verify-cache.ts#reportOf"],
  law: {
    statement:
      "reportOf reads text that is not a dry-run plan as a task without a cache, so that a failed dry run never fails a verify.",
    authority: AUTHORITY,
    limits: "Evaluated on arbitrary strings.",
  },
  histories: {
    arbitrary: record({ text: string() }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (): CacheReport => ({ kind: "none" }),
  driver: ({ text }, observe) => {
    observe("result", reportOf(text));
  },
  check: (_plan, observations, expected) =>
    checkReport(observations, "unreadable text to cache report", expected),
});

oracleProperty({
  id: "msch.verify-cache.locked-out",
  owns: ["src/cli/verify-workspace/verify-cache.ts#isLockedOut"],
  law: {
    statement:
      "isLockedOut is true exactly when a line of the output of vp starts with its own message that the task cache was locked, so that verify runs that task again and never one that failed for a reason of its own.",
    authority: "the output of vp run while another process holds the lock of its cache.db",
    limits: "Evaluated on the messages of vite-plus 1.12.0 among lines of a task.",
  },
  histories: {
    arbitrary: record({
      before: otherLinesArb,
      locked: lockedLinesArb,
      after: otherLinesArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ locked }) => Arr.isReadonlyArrayNonEmpty(locked),
  driver: ({ before, locked, after }, observe) => {
    observe("result", isLockedOut(Arr.join([...before, ...locked, ...after], "\n")));
  },
  check: (_plan, observations, expected) =>
    checkReport(observations, "output of vp to a locked cache", expected),
});
