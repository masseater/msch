import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Number as Num, Option, Record as Rec, String as Str, pipe } from "effect";
import { constantFrom, dictionary, integer, record } from "fast-check";
import type { Arbitrary } from "fast-check";

import {
  headroomBytes,
  mergedPeaks,
  priorBytes,
  reservedBytes,
  rowsOf,
  treeBytes,
  usedBytes,
} from "./verify-memory.ts";
import type { ProcessRow } from "./verify-memory.ts";

/** @hime5 msch.test.verify-memory.zero */
const ZERO = 0;

/** @hime5 msch.test.verify-memory.one */
const ONE = 1;

/** @hime5 msch.test.verify-memory.runs */
const RUNS = 100;

/** @hime5 msch.test.verify-memory.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.verify-memory.authority */
const AUTHORITY =
  "the load scheduler of the shared verify action before it moved into msch, extended with the memory condition decided on 2026-12-19";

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
}

/** @hime5 msch.test.verify-memory.memory-case */
interface MemoryCase {
  readonly rows: readonly ProcessRow[];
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

const bytesArb: Arbitrary<Readonly<Record<string, number>>> = dictionary(
  constantFrom(...TASKS),
  integer({ min: ZERO, max: MAX_BYTES }),
);

const specEntry = (index: number): readonly [string, Arbitrary<RowSpec>] => [
  String(index),
  record({
    parentIndex: integer({ min: ZERO, max: index }),
    kib: integer({ min: ONE, max: MAX_KIB }),
  }),
];

/** @hime5 msch.test.verify-memory.specs-arb */
const specsArb = record(Rec.fromEntries(Arr.makeBy(MAX_ROWS, specEntry)));

/** @hime5 msch.test.verify-memory.memory-arb */
const memoryArb: Arbitrary<MemoryCase> = integer({ min: ONE, max: MAX_ROWS }).chain((count) =>
  record({
    specs: specsArb,
    pick: integer({ min: ZERO, max: MAX_ROWS }),
    current: bytesArb,
    peaks: bytesArb,
    observed: bytesArb,
    share: integer({ min: ONE, max: MAX_BYTES }),
    limit: integer({ min: ONE, max: MAX_LIMIT }),
  }).map(({ specs, pick, current, peaks, observed, share, limit }) => {
    const rows = pipe(
      Rec.values(specs),
      Arr.take(count),
      Arr.map((spec, index) => rowFrom(spec, index)),
    );
    const root = pipe(
      Arr.get(rows, pick % count),
      Option.map((row) => row.pid),
      Option.getOrElse(() => INIT_PID),
    );
    return { rows, root, current, peaks, observed, share, limit };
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
    Arr.map(([task, bytes]) => Math.max(ZERO, expectedFor(peaks, task, share) - bytes)),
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
        Option.getOrElse(Rec.get(peaks, key), () => ZERO),
        Option.getOrElse(Rec.get(observed, key), () => ZERO),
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
  return ["  PID  PPID   RSS", ...lines, ""].join("\n");
};

/** @hime5 msch.test.verify-memory.observed-memory */
interface ObservedMemory {
  readonly rows: readonly ProcessRow[];
  readonly tree: number;
  readonly used: number;
  readonly reserved: number;
  readonly headroom: number;
  readonly merged: Readonly<Record<string, number>>;
  readonly prior: number;
}

const observedMemory = (input: MemoryCase): ObservedMemory => {
  const rows = rowsOf(psText(input.rows));
  const used = usedBytes(rows);
  const reserved = reservedBytes(new Map(Rec.toEntries(input.current)), input.peaks, input.share);
  return {
    rows,
    tree: treeBytes(rows, input.root),
    used,
    reserved,
    headroom: headroomBytes({ usedBytes: used, reservedBytes: reserved, limitBytes: input.limit }),
    merged: mergedPeaks(input.peaks, new Map(Rec.toEntries(input.observed))),
    prior: priorBytes(input.share, new Map(Rec.toEntries(input.observed))),
  };
};

oracleProperty({
  id: "verify.memory-accounting",
  owns: [
    "src/verify-workspace/verify-memory.ts#rowsOf",
    "src/verify-workspace/verify-memory.ts#treeBytes",
    "src/verify-workspace/verify-memory.ts#usedBytes",
    "src/verify-workspace/verify-memory.ts#reservedBytes",
    "src/verify-workspace/verify-memory.ts#headroomBytes",
    "src/verify-workspace/verify-memory.ts#mergedPeaks",
    "src/verify-workspace/verify-memory.ts#priorBytes",
  ],
  law: {
    statement:
      "For any process table, rowsOf reads every row of the ps text in KiB and nothing else, treeBytes of a process is the memory of that process and all its descendants, and usedBytes is the memory of every process in the table. For any recorded peaks, reservedBytes is the sum, over the running tasks, of what each is still expected to grow by (never below zero, an equal share of the memory limit for each core for a task never seen), headroomBytes is the memory limit less usedBytes, that reservation and a tenth of the limit, so memory the kernel only caches is never counted as used, and mergedPeaks keeps the larger peak of every task. priorBytes of a run is the larger of the equal share and the heaviest peak seen in that run.",
    authority: AUTHORITY,
    limits:
      "Assumes ps prints one row per process as pid, parent pid and resident KiB, and that a child never has a lower row than its parent. Pages that processes share count once for each of them, so usedBytes can exceed what the kernel reports.",
  },
  histories: {
    arbitrary: memoryArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (input) => {
    const used = pipe(
      input.rows,
      Arr.map((row) => row.bytes),
      Num.sumAll,
    );
    const reserved = reservedIn(input.current, input.peaks, input.share);
    return {
      rows: input.rows,
      tree: subtreeBytes(input.rows, input.root),
      used,
      reserved,
      headroom: input.limit - used - reserved - input.limit * MARGIN_SHARE,
      merged: mergedIn(input.peaks, input.observed),
      prior: Math.max(input.share, ...Rec.values(input.observed)),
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
    observe("prior", seen.prior);
  },
  check: (_input, observations, expected): Verdict =>
    differs(
      "rows",
      "every row of the ps text is read with its memory in bytes",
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
    differs(
      "prior",
      "a task never seen is expected to need at least the heaviest task seen in this run",
      observedAt(observations, "prior"),
      expected.prior,
    ) ??
    pass,
});
