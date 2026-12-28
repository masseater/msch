import { Array as Arr, pipe } from "effect";

import { refsIn, withoutRefs } from "./shared-actions.ts";

/** @hime5 msch.drift.single-ref */
const SINGLE_REF = 1;

/**
 * @hime5 msch.drift.ci-drift
 * @internal
 */
export interface CiDrift {
  readonly file: string;
  readonly reason: "setup" | "ref" | "workflow";
  readonly actual: string;
  readonly expected: string;
}

/**
 * @hime5 msch.drift.pinned
 * @internal
 */
export interface Pinned {
  readonly file: string;
  readonly source: string;
}

/**
 * @hime5 msch.drift.stages
 * @internal
 */
export interface Stages {
  readonly file: string;
  readonly previous: string;
  readonly setup: string;
  readonly source: string;
}

/** @internal */
export const refDrift = (sources: readonly Pinned[]): readonly CiDrift[] => {
  const pinned = pipe(
    sources,
    Arr.filter(({ source }) => !Arr.isReadonlyArrayEmpty(refsIn(source))),
  );
  const distinct = new Set(
    pipe(
      pinned,
      Arr.flatMap(({ source }) => refsIn(source)),
    ),
  );
  if (distinct.size <= SINGLE_REF) {
    return [];
  }
  return pipe(
    pinned,
    Arr.map(({ file }): CiDrift => ({ file, reason: "ref", actual: "", expected: "" })),
  );
};

/** @internal */
export const changeDrift = (changes: readonly Stages[]): readonly CiDrift[] =>
  pipe(
    changes,
    Arr.flatMap(({ file, previous, setup, source }) =>
      pipe(
        [
          { reason: "setup", before: previous, after: setup },
          { reason: "workflow", before: setup, after: source },
        ] as const,
        Arr.map(({ reason, before, after }) => ({
          reason,
          actual: withoutRefs(before),
          expected: withoutRefs(after),
        })),
        Arr.filter(({ actual, expected }) => actual !== expected),
        Arr.map(({ reason, actual, expected }): CiDrift => ({ file, reason, actual, expected })),
      ),
    ),
  );
