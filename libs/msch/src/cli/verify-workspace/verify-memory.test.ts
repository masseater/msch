import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Number as Num, Option, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, dictionary, integer, record } from "fast-check";
import type { Arbitrary } from "fast-check";

import {
  headroomBytes,
  mergedPeaks,
  reservedBytes,
  rowsOf,
  treeBytes,
  usedBytes,
  weighedRow,
} from "./verify-memory.ts";
import type { ProcessRow } from "./verify-memory.ts";

/** @hime5 msch.test.verify-memory.lowest */
const LOWEST = 0;

/** @hime5 msch.test.verify-memory.no-bytes */
const NO_BYTES = 0;

/** @hime5 msch.test.verify-memory.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.verify-memory.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.verify-memory.rounding-kib */
const ROUNDING_KIB = 1;

/** @hime5 msch.test.verify-memory.runs */
const RUNS = 100;

/** @hime5 msch.test.verify-memory.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.verify-memory.authority */
const AUTHORITY =
  "the load scheduler of the shared verify action before it moved into msch, extended with the memory condition decided on 2026-12-19 and weighed by proportional set size since 2026-12-20";

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.verify-memory.first-pid */
const FIRST_PID = 100;

/** @hime5 msch.test.verify-memory.init-pid */
const INIT_PID = 1;

/** @hime5 msch.test.verify-memory.kibibyte */
const KIBIBYTE = 1024;

/** @hime5 msch.test.verify-memory.max-rows */
const MAX_ROWS = 12;

/** @hime5 msch.test.verify-memory.max-kib */
const MAX_KIB = 4096;

/** @hime5 msch.test.verify-memory.max-bytes */
const MAX_BYTES = 50;

/** @hime5 msch.test.verify-memory.pad */
const PAD = 7;

/** @hime5 msch.test.verify-memory.max-limit */
const MAX_LIMIT = 67_108_864;

/** @hime5 msch.test.verify-memory.margin-share */
const MARGIN_SHARE = 0.1;

/** @hime5 msch.test.verify-memory.tasks */
const TASKS: readonly string[] = ["check:a", "check:b", "test:a", "test:b", "build"];

/** @hime5 msch.test.verify-memory.row-spec */
interface RowSpec {
  readonly parentIndex: number;
  readonly kib: number;
  readonly pss: number;
  readonly measured: boolean;
}

/** @hime5 msch.test.verify-memory.memory-case */
interface MemoryCase {
  readonly rows: readonly ProcessRow[];
  readonly proportional: Readonly<Record<string, number>>;
  readonly root: number;
  readonly current: Readonly<Record<string, number>>;
  readonly peaks: Readonly<Record<string, number>>;
  readonly observed: Readonly<Record<string, number>>;
  readonly share: number;
  readonly limit: number;
}

const rowFrom = (spec: RowSpec, index: number): ProcessRow => {
  let parent = INIT_PID;
  if (spec.parentIndex < index) {
    parent = FIRST_PID + spec.parentIndex;
  }
  return { pid: FIRST_PID + index, parent, bytes: spec.kib * KIBIBYTE };
};

const proportionalEntry = (
  spec: RowSpec,
  index: number,
): readonly (readonly [string, number])[] => {
  if (!spec.measured) {
    return [];
  }
  return [[String(FIRST_PID + index), spec.pss * KIBIBYTE]];
};

const bytesArb: Arbitrary<Readonly<Record<string, number>>> = dictionary(
  constantFrom(...TASKS),
  integer({ min: LOWEST, max: MAX_BYTES }),
);

const specEntry = (index: number): readonly [string, Arbitrary<RowSpec>] => [
  String(index),
  record({
    parentIndex: integer({ min: LOWEST, max: index }),
    kib: integer({ min: AT_LEAST, max: MAX_KIB }),
    pss: integer({ min: LOWEST, max: MAX_KIB }),
    measured: boolean(),
  }),
];

/** @hime5 msch.test.verify-memory.specs-arb */
const specsArb = record(Rec.fromEntries(Arr.makeBy(MAX_ROWS, specEntry)));

/** @hime5 msch.test.verify-memory.memory-arb */
const memoryArb: Arbitrary<MemoryCase> = integer({ min: AT_LEAST, max: MAX_ROWS }).chain((count) =>
  record({
    specs: specsArb,
    pick: integer({ min: LOWEST, max: MAX_ROWS }),
    current: bytesArb,
    peaks: bytesArb,
    observed: bytesArb,
    share: integer({ min: AT_LEAST, max: MAX_BYTES }),
    limit: integer({ min: AT_LEAST, max: MAX_LIMIT }),
  }).map(({ specs, pick, current, peaks, observed, share, limit }) => {
    const taken = pipe(Rec.values(specs), Arr.take(count));
    const rows = pipe(
      taken,
      Arr.map((spec, index) => rowFrom(spec, index)),
    );
    const proportional = pipe(taken, Arr.flatMap(proportionalEntry), Rec.fromEntries);
    const root = pipe(
      Arr.get(rows, pick % count),
      Option.map((row) => row.pid),
      Option.getOrElse(() => INIT_PID),
    );
    return { rows, proportional, root, current, peaks, observed, share, limit };
  }),
);

const subtreeBytes = (rows: readonly ProcessRow[], root: number): number => {
  const members = new Set<number>([root]);
  for (const row of rows) {
    if (members.has(row.parent)) {
      members.add(row.pid);
    }
  }
  return pipe(
    rows,
    Arr.filter((row) => members.has(row.pid)),
    Arr.map((row) => row.bytes),
    Num.sumAll,
  );
};

const expectedFor = (
  peaks: Readonly<Record<string, number>>,
  task: string,
  share: number,
): number =>
  pipe(
    Rec.get(peaks, task),
    Option.getOrElse(() => share),
  );

const reservedIn = (
  current: Readonly<Record<string, number>>,
  peaks: Readonly<Record<string, number>>,
  share: number,
): number =>
  pipe(
    Rec.toEntries(current),
    Arr.map(([task, bytes]) => Math.max(NO_BYTES, expectedFor(peaks, task, share) - bytes)),
    Num.sumAll,
  );

const mergedIn = (
  peaks: Readonly<Record<string, number>>,
  observed: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> => {
  const keys = Arr.dedupe([...Rec.keys(peaks), ...Rec.keys(observed)]);
  return pipe(
    keys,
    Arr.map((key): readonly [string, number] => [
      key,
      Math.max(
        Option.getOrElse(Rec.get(peaks, key), () => NO_BYTES),
        Option.getOrElse(Rec.get(observed, key), () => NO_BYTES),
      ),
    ]),
    Rec.fromEntries,
  );
};

const padded = (value: number): string => pipe(String(value), Str.padStart(PAD));

const psText = (rows: readonly ProcessRow[]): string => {
  const lines = pipe(
    rows,
    Arr.map((row) => `${padded(row.pid)} ${padded(row.parent)} ${padded(row.bytes / KIBIBYTE)}`),
  );
  return pipe(["  PID  PPID   RSS", ...lines, ""], Arr.join("\n"));
};

const rollupText = (row: ProcessRow, bytes: number): string =>
  pipe(
    [
      "55d1c0000000-7ffc9a5f2000 ---p 00000000 00:00 0                          [rollup]",
      `Rss:            ${padded(row.bytes / KIBIBYTE)} kB`,
      `Pss_Anon:       ${padded(bytes / KIBIBYTE + ROUNDING_KIB)} kB`,
      `Pss:            ${padded(bytes / KIBIBYTE)} kB`,
      `Pss_File:       ${padded(NO_BYTES)} kB`,
      "",
    ],
    Arr.join("\n"),
  );

const rollupOf = (input: MemoryCase, row: ProcessRow): Option.Option<string> =>
  pipe(
    Rec.get(input.proportional, String(row.pid)),
    Option.map((bytes) => rollupText(row, bytes)),
  );

const weightOf = (input: MemoryCase, row: ProcessRow): ProcessRow => ({
  ...row,
  bytes: Option.getOrElse(Rec.get(input.proportional, String(row.pid)), () => row.bytes),
});

/** @hime5 msch.test.verify-memory.observed-memory */
interface ObservedMemory {
  readonly rows: readonly ProcessRow[];
  readonly tree: number;
  readonly used: number;
  readonly reserved: number;
  readonly headroom: number;
  readonly merged: Readonly<Record<string, number>>;
}

const observedMemory = (input: MemoryCase): ObservedMemory => {
  const rows = pipe(
    rowsOf(psText(input.rows)),
    Arr.map((row) => weighedRow(row, rollupOf(input, row))),
  );
  const used = usedBytes(rows);
  const reserved = reservedBytes(new Map(Rec.toEntries(input.current)), input.peaks, input.share);
  return {
    rows,
    tree: treeBytes(rows, input.root),
    used,
    reserved,
    headroom: headroomBytes({ usedBytes: used, reservedBytes: reserved, limitBytes: input.limit }),
    merged: mergedPeaks(input.peaks, new Map(Rec.toEntries(input.observed))),
  };
};

oracleProperty({
  id: "verify.memory-accounting",
  owns: [
    "src/cli/verify-workspace/verify-memory.ts#rowsOf",
    "src/cli/verify-workspace/verify-memory.ts#weighedRow",
    "src/cli/verify-workspace/verify-memory.ts#proportionalBytes",
    "src/cli/verify-workspace/verify-memory.ts#treeBytes",
    "src/cli/verify-workspace/verify-memory.ts#usedBytes",
    "src/cli/verify-workspace/verify-memory.ts#reservedBytes",
    "src/cli/verify-workspace/verify-memory.ts#headroomBytes",
    "src/cli/verify-workspace/verify-memory.ts#mergedPeaks",
  ],
  law: {
    statement:
      "For any process table, rowsOf reads every row of the ps text in KiB and nothing else, and weighedRow weighs each process by the proportional set size its smaps_rollup reports, so a page that processes share counts once in all, or by its resident size when the kernel gives no rollup for it. treeBytes of a process is the weight of that process and all its descendants, and usedBytes is the weight of every process in the table. For any recorded peaks, reservedBytes is the sum, over the running tasks, of what each is still expected to grow by (never below zero, an equal share of the memory limit for each core for a task never seen, whatever the other tasks of the run weigh), headroomBytes is the memory limit less usedBytes, that reservation and a tenth of the limit, so memory the kernel only caches is never counted as used, and mergedPeaks keeps the larger peak of every task.",
    authority: AUTHORITY,
    limits:
      "Assumes ps prints one row per process as pid, parent pid and resident KiB, that a child never has a lower row than its parent, and that smaps_rollup gives the proportional set size on a line named Pss in KiB. A process whose rollup cannot be read, such as another user's, one that has exited or any process on a system without /proc, weighs its resident size, so the pages it shares count once for each such process.",
  },
  histories: {
    arbitrary: memoryArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (input) => {
    const weights = pipe(
      input.rows,
      Arr.map((row) => weightOf(input, row)),
    );
    const used = pipe(
      weights,
      Arr.map((row) => row.bytes),
      Num.sumAll,
    );
    const reserved = reservedIn(input.current, input.peaks, input.share);
    return {
      rows: weights,
      tree: subtreeBytes(weights, input.root),
      used,
      reserved,
      headroom: input.limit - used - reserved - input.limit * MARGIN_SHARE,
      merged: mergedIn(input.peaks, input.observed),
    };
  },
  driver: (input, observe) => {
    const seen = observedMemory(input);
    observe("rows", seen.rows);
    observe("tree", seen.tree);
    observe("used", seen.used);
    observe("reserved", seen.reserved);
    observe("headroom", seen.headroom);
    observe("merged", seen.merged);
  },
  check: (_input, observations, expected): Verdict =>
    differs(
      "rows",
      "every row of the ps text is read and weighed by its proportional or resident size in bytes",
      observedAt(observations, "rows"),
      expected.rows,
    ) ??
    differs(
      "tree",
      "a process tree weighs the process and all its descendants",
      observedAt(observations, "tree"),
      expected.tree,
    ) ??
    differs(
      "used",
      "the memory in use is that of every process in the table",
      observedAt(observations, "used"),
      expected.used,
    ) ??
    differs(
      "reserved",
      "the reservation is what the running tasks are still expected to grow by",
      observedAt(observations, "reserved"),
      expected.reserved,
    ) ??
    differs(
      "headroom",
      "the headroom is the limit less the memory in use, the reservation and a tenth of the limit",
      observedAt(observations, "headroom"),
      expected.headroom,
    ) ??
    differs(
      "merged",
      "the merged peaks keep the larger value of every task",
      observedAt(observations, "merged"),
      expected.merged,
    ) ??
    pass,
});
