import { availableParallelism, totalmem } from "node:os";
import { constrainedMemory } from "node:process";

import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Number as Num,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { reachable } from "./load-scheduler.ts";
import type { NumberRecord } from "./verify-json.ts";

/** @hime5 msch.verify-memory.none */
const NONE = 0;

/** @hime5 msch.verify-memory.kibibyte */
const KIBIBYTE = 1024;

/** @hime5 msch.verify-memory.margin-share */
const MARGIN_SHARE = 0.1;

/** @hime5 msch.verify-memory.proportional-field */
const PROPORTIONAL_FIELD = "Pss";

/** @hime5 msch.verify-memory.field-separator */
const FIELD_SEPARATOR = ":";

/** @hime5 msch.verify-memory.process-row */
export interface ProcessRow {
  readonly pid: number;
  readonly parent: number;
  readonly bytes: number;
}

/** @hime5 msch.verify-memory.peaks */
export type Peaks = NumberRecord;

/** @hime5 msch.verify-memory.headroom */
export interface Headroom {
  readonly usedBytes: number;
  readonly reservedBytes: number;
  readonly limitBytes: number;
}

const rowOf = (line: string): Option.Option<ProcessRow> => {
  const [pid, parent, kibibytes] = pipe(
    Str.split(line, " "),
    Arr.filter(Str.isNonEmpty),
    Arr.map(Number),
  );
  return pipe(
    Option.all([
      Option.fromNullishOr(pid),
      Option.fromNullishOr(parent),
      Option.fromNullishOr(kibibytes),
    ]),
    Option.filter((found) =>
      pipe(
        found,
        Arr.every((column) => Number.isFinite(column)),
      ),
    ),
    Option.map(([id, ppid, size]) => ({ pid: id, parent: ppid, bytes: size * KIBIBYTE })),
  );
};

export const rowsOf = (text: string): readonly ProcessRow[] =>
  pipe(
    Str.split(text, "\n"),
    Arr.flatMap((line) => Arr.fromOption(rowOf(line))),
  );

const kibibytesIn = (value: string): Option.Option<number> =>
  pipe(
    Str.split(value, " "),
    Arr.filter(Str.isNonEmpty),
    Arr.head,
    Option.map(Number),
    Option.filter(Number.isFinite),
  );

const proportionalValue = (line: string): Option.Option<string> => {
  const [field, value] = Str.split(line, FIELD_SEPARATOR);
  return pipe(
    Option.fromNullishOr(value),
    Option.filter(() => field === PROPORTIONAL_FIELD),
  );
};

export const proportionalBytes = (rollup: string): Option.Option<number> =>
  pipe(
    Str.split(rollup, "\n"),
    Arr.findFirst(proportionalValue),
    Option.flatMap(kibibytesIn),
    Option.map((kibibytes) => kibibytes * KIBIBYTE),
  );

export const weighedRow = (row: ProcessRow, rollup: Option.Option<string>): ProcessRow => ({
  ...row,
  bytes: pipe(
    rollup,
    Option.flatMap(proportionalBytes),
    Option.getOrElse(() => row.bytes),
  ),
});

const weighed = (row: ProcessRow): Effect.Effect<ProcessRow, never, FileSystem.FileSystem> =>
  Effect.gen(function* weighing() {
    const files = yield* FileSystem.FileSystem;
    const rollup = yield* files.readFileString(`/proc/${row.pid}/smaps_rollup`).pipe(
      Effect.tapError(({ message }) =>
        Effect.logDebug(`process ${row.pid} is counted by its resident size: ${message}`),
      ),
      Effect.option,
    );
    return weighedRow(row, rollup);
  });

/**
 * @hime5 msch.verify-memory.process-rows
 * @internal
 */
export const processRows = run("ps", ["-eo", "pid=,ppid=,rss="]).pipe(
  Effect.map(rowsOf),
  Effect.orElseSucceed((): readonly ProcessRow[] => []),
  Effect.flatMap((rows) => Effect.forEach(rows, weighed, { concurrency: "unbounded" })),
);

export const usedBytes = (rows: readonly ProcessRow[]): number =>
  pipe(
    rows,
    Arr.map((row) => row.bytes),
    Num.sumAll,
  );

export const treeBytes = (rows: readonly ProcessRow[], root: number): number => {
  const groups = pipe(
    rows,
    Arr.groupBy((row) => String(row.parent)),
  );
  const members = reachable(
    (pid: number) =>
      pipe(
        Rec.get(groups, String(pid)),
        Option.getOrElse((): readonly ProcessRow[] => []),
        Arr.map((row) => row.pid),
      ),
    [root],
  );
  return usedBytes(
    pipe(
      rows,
      Arr.filter((row) => members.has(row.pid)),
    ),
  );
};

export const expectedBytes = (peaks: Peaks, task: string, share: number): number =>
  pipe(
    Rec.get(peaks, task),
    Option.getOrElse(() => share),
  );

export const reservedBytes = (
  current: ReadonlyMap<string, number>,
  peaks: Peaks,
  share: number,
): number =>
  pipe(
    [...current],
    Arr.map(([task, bytes]) => Math.max(NONE, expectedBytes(peaks, task, share) - bytes)),
    Num.sumAll,
  );

export const headroomBytes = ({
  usedBytes: used,
  reservedBytes: reserved,
  limitBytes: limit,
}: Headroom): number => limit - used - reserved - limit * MARGIN_SHARE;

export const mergedPeaks = (peaks: Peaks, observed: ReadonlyMap<string, number>): Peaks =>
  Arr.reduce([...observed], peaks, (merged, [task, bytes]) => ({
    ...merged,
    [task]: Math.max(
      bytes,
      Option.getOrElse(Rec.get(merged, task), () => NONE),
    ),
  }));

export const limitBytes = (): number => {
  const constrained = constrainedMemory();
  if (constrained > NONE) {
    return Math.min(constrained, totalmem());
  }
  return totalmem();
};

export const shareBytes = (): number => limitBytes() / availableParallelism();
